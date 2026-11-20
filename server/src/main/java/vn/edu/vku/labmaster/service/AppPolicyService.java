package vn.edu.vku.labmaster.service;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.node.ArrayNode;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.data.domain.PageRequest;
import org.springframework.stereotype.Service;
import vn.edu.vku.labmaster.dto.ApiException;
import vn.edu.vku.labmaster.dto.AppPolicyDtos.AppBlockDto;
import vn.edu.vku.labmaster.dto.AppPolicyDtos.PolicyDto;
import vn.edu.vku.labmaster.dto.AppPolicyDtos.PolicyRequest;
import vn.edu.vku.labmaster.entity.AppBlockAction;
import vn.edu.vku.labmaster.entity.AppBlockEvent;
import vn.edu.vku.labmaster.entity.AppPolicy;
import vn.edu.vku.labmaster.entity.AppPolicyMode;
import vn.edu.vku.labmaster.entity.Computer;
import vn.edu.vku.labmaster.entity.User;
import vn.edu.vku.labmaster.repository.AppBlockEventRepository;
import vn.edu.vku.labmaster.repository.AppPolicyRepository;
import vn.edu.vku.labmaster.repository.ComputerRepository;
import vn.edu.vku.labmaster.repository.UserRepository;
import vn.edu.vku.labmaster.tcp.ClientSession;
import vn.edu.vku.labmaster.tcp.Json;
import vn.edu.vku.labmaster.tcp.Opcode;
import vn.edu.vku.labmaster.tcp.SessionRegistry;
import vn.edu.vku.labmaster.websocket.ComputerStatusPublisher;

import java.time.LocalDateTime;
import java.time.temporal.ChronoUnit;
import java.util.*;
import java.util.regex.Pattern;
import java.util.stream.Collectors;

/**
 * Chế độ tập trung – chặn ứng dụng (v1.6 – F5). Chính sách lưu theo phòng (app_policies), đẩy xuống Agent bằng
 * {@code APP_POLICY 0x0060} (docs/01); Agent báo lại {@code APP_BLOCKED 0x0061} → lưu app_block_events + đẩy
 * {@code /topic/app-blocks}.
 *
 * <p>Ghi DB + gửi tới mọi máy online của phòng chạy trong lock của phòng → không chạy xen với StateRestorer (máy vừa
 * kết nối lại luôn nhận chính sách MỚI NHẤT).
 */
@Service
public class AppPolicyService {

    private static final Logger log = LoggerFactory.getLogger(AppPolicyService.class);

    /** docs/01 0x0060: tên file thực thi chữ thường, đuôi .exe. */
    public static final Pattern PROCESS_NAME = Pattern.compile("^[a-z0-9._+ -]{1,60}\\.exe$");
    public static final int MAX_PROCESSES = 200;
    public static final int MAX_MESSAGE = 200;
    static final int BLOCKS_PER_MINUTE = 30;

    /** Chính sách đã chuẩn hóa (dùng chung cho REST và lịch FOCUS_ON). */
    public record Normalized(AppPolicyMode mode, List<String> processes, String message) {}

    private final AppPolicyRepository policies;
    private final AppBlockEventRepository blocks;
    private final ComputerRepository computers;
    private final UserRepository users;
    private final SessionRegistry registry;
    private final RoomLocks roomLocks;
    private final ComputerStatusPublisher publisher;
    private final AuditService audit;
    private final PerKeyRateLimiter blockLimiter;

    @org.springframework.beans.factory.annotation.Autowired
    public AppPolicyService(AppPolicyRepository policies, AppBlockEventRepository blocks, ComputerRepository computers,
                            UserRepository users, SessionRegistry registry, RoomLocks roomLocks,
                            ComputerStatusPublisher publisher, AuditService audit) {
        this(policies, blocks, computers, users, registry, roomLocks, publisher, audit,
                new PerKeyRateLimiter(BLOCKS_PER_MINUTE, 60_000, System::currentTimeMillis));
    }

    AppPolicyService(AppPolicyRepository policies, AppBlockEventRepository blocks, ComputerRepository computers,
                     UserRepository users, SessionRegistry registry, RoomLocks roomLocks,
                     ComputerStatusPublisher publisher, AuditService audit, PerKeyRateLimiter blockLimiter) {
        this.policies = policies;
        this.blocks = blocks;
        this.computers = computers;
        this.users = users;
        this.registry = registry;
        this.roomLocks = roomLocks;
        this.publisher = publisher;
        this.audit = audit;
        this.blockLimiter = blockLimiter;
    }

    // ------------------------------------------------------------------ chuẩn hóa (thuần, test được)

    /**
     * trim → bỏ đường dẫn (chỉ giữ tên file) → chữ thường → thêm ".exe" nếu thiếu → kiểm regex docs/01 → bỏ trùng
     * (giữ thứ tự) → tối đa 200. Mục rỗng bị bỏ qua; mục sai → 400 liệt kê tối đa 5 mục sai.
     */
    public static List<String> normalizeProcesses(Collection<String> raw) {
        if (raw == null) return List.of();
        LinkedHashSet<String> out = new LinkedHashSet<>();
        List<String> bad = new ArrayList<>();
        for (String r : raw) {
            if (r == null) continue;
            String n = r.trim();
            int slash = Math.max(n.lastIndexOf('\\'), n.lastIndexOf('/'));
            if (slash >= 0) n = n.substring(slash + 1).trim();
            if (n.isEmpty()) continue;
            n = n.toLowerCase(Locale.ROOT);
            if (!n.endsWith(".exe")) n = n + ".exe";
            if (!PROCESS_NAME.matcher(n).matches()) {
                bad.add(r.trim());
                continue;
            }
            out.add(n);
        }
        if (!bad.isEmpty()) {
            throw ApiException.badRequest("Tên ứng dụng không hợp lệ: " + String.join(", ", bad.subList(0, Math.min(5, bad.size())))
                    + " (chỉ gồm chữ, số, dấu . _ + - và khoảng trắng, tối đa 60 ký tự + .exe)");
        }
        if (out.size() > MAX_PROCESSES) throw ApiException.badRequest("Tối đa " + MAX_PROCESSES + " ứng dụng trong danh sách");
        return List.copyOf(out);
    }

    public static AppPolicyMode parseMode(String mode) {
        try {
            return AppPolicyMode.valueOf(mode == null ? "" : mode.trim().toUpperCase(Locale.ROOT));
        } catch (IllegalArgumentException e) {
            throw ApiException.badRequest("mode phải là OFF, BLACKLIST hoặc WHITELIST");
        }
    }

    public static Normalized normalize(PolicyRequest req) {
        if (req == null) throw ApiException.badRequest("Thiếu body");
        AppPolicyMode mode = parseMode(req.mode());
        List<String> procs = normalizeProcesses(req.processes());
        if (mode == AppPolicyMode.WHITELIST && procs.isEmpty()) {
            throw ApiException.badRequest("Chế độ \"Chỉ cho phép\" cần ít nhất 1 ứng dụng trong danh sách");
        }
        String msg = req.message() == null || req.message().isBlank() ? null : req.message().trim();
        if (msg != null && msg.length() > MAX_MESSAGE) throw ApiException.badRequest("Lời nhắn tối đa " + MAX_MESSAGE + " ký tự");
        return new Normalized(mode, procs, msg);
    }

    /** params của lịch FOCUS_ON: {mode: BLACKLIST|WHITELIST, processes, message}. */
    public static Normalized normalizeFocusParams(JsonNode params) {
        if (params == null || !params.isObject()) throw ApiException.badRequest("FOCUS_ON cần params {mode, processes, message}");
        List<String> procs = new ArrayList<>();
        JsonNode p = params.get("processes");
        if (p != null && !p.isNull()) {
            if (!p.isArray()) throw ApiException.badRequest("params.processes phải là mảng");
            p.forEach(x -> procs.add(x.asText("")));
        }
        Normalized n = normalize(new PolicyRequest(params.path("mode").asText(null), procs,
                params.hasNonNull("message") ? params.get("message").asText() : null));
        if (n.mode() == AppPolicyMode.OFF) throw ApiException.badRequest("FOCUS_ON cần mode BLACKLIST hoặc WHITELIST");
        return n;
    }

    /** Payload APP_POLICY (docs/01): OFF luôn gửi danh sách rỗng. */
    public static Map<String, Object> payload(AppPolicyMode mode, List<String> processes, String message) {
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("mode", mode.name());
        m.put("processes", mode == AppPolicyMode.OFF ? List.of() : processes);
        m.put("message", mode == AppPolicyMode.OFF ? null : message);
        return m;
    }

    // ------------------------------------------------------------------ REST

    public PolicyDto get(Integer roomId) {
        return policies.findById(roomId).map(this::toDto)
                .orElseGet(() -> new PolicyDto(roomId, AppPolicyMode.OFF.name(), List.of(), null, null, null));
    }

    public PolicyDto update(Integer roomId, PolicyRequest req, Integer actorId, String auditSuffix) {
        return apply(roomId, normalize(req), actorId, auditSuffix);
    }

    /** FOCUS_OFF (lịch): tắt chặn, GIỮ danh sách + lời nhắn để lần bật sau dùng lại. */
    public PolicyDto turnOff(Integer roomId, Integer actorId, String auditSuffix) {
        AppPolicy cur = policies.findById(roomId).orElse(null);
        List<String> procs = cur == null ? List.of() : list(cur.getProcesses());
        return apply(roomId, new Normalized(AppPolicyMode.OFF, procs, cur == null ? null : cur.getMessage()), actorId, auditSuffix);
    }

    /** Lưu + gửi APP_POLICY tới mọi máy online của phòng (trong lock phòng) + audit + publish. */
    public PolicyDto apply(Integer roomId, Normalized n, Integer actorId, String auditSuffix) {
        int[] sent = {0};
        AppPolicy saved = roomLocks.call(roomId, () -> {
            AppPolicy p = policies.findById(roomId).orElseGet(() -> new AppPolicy(roomId));
            p.setMode(n.mode());
            ArrayNode arr = Json.MAPPER.createArrayNode();
            n.processes().forEach(arr::add);
            p.setProcesses(arr);
            p.setMessage(n.message());
            p.setUpdatedBy(actorId);
            p.setUpdatedAt(LocalDateTime.now().truncatedTo(ChronoUnit.MICROS));
            AppPolicy s = policies.save(p);
            byte[] body = Json.bytes(payload(n.mode(), n.processes(), n.message()));
            for (ClientSession cs : registry.inRoom(roomId)) {
                if (cs.send(Opcode.APP_POLICY, body)) sent[0]++;
            }
            return s;
        });
        audit.log(actorId, null, "APP_POLICY", "roomId=" + roomId + ", mode=" + n.mode() + ", n=" + n.processes().size()
                + (auditSuffix == null ? "" : ", " + auditSuffix));
        log.info("Chế độ tập trung phòng {}: {} ({} ứng dụng) → gửi APP_POLICY {} máy", roomId, n.mode(), n.processes().size(), sent[0]);
        PolicyDto dto = toDto(saved);
        publisher.send("/topic/rooms/" + roomId + "/app-policy", roomId, dto);
        return dto;
    }

    /** Số máy đang online của phòng nhận được lần gửi gần nhất – dùng cho kết quả lịch hẹn. */
    public int onlineCount(Integer roomId) {
        return registry.inRoom(roomId).size();
    }

    public List<AppBlockDto> blocks(Integer roomId, int limit) {
        int lim = Math.max(1, Math.min(limit, 500));
        List<AppBlockEvent> list = blocks.findByRoomIdOrderByCreatedAtDescIdDesc(roomId, PageRequest.of(0, lim));
        Map<Integer, String> names = computerNames(list.stream().map(AppBlockEvent::getComputerId).collect(Collectors.toSet()));
        return list.stream().map(e -> toDto(e, names.get(e.getComputerId()))).toList();
    }

    // ------------------------------------------------------------------ TCP

    /** StateRestorer (trong lock phòng): phòng đã từng cấu hình chính sách → gửi lại (cả OFF, để Agent bỏ chính sách cũ). */
    public void sendOnRestore(ClientSession s, Integer roomId) {
        policies.findById(roomId).ifPresent(p ->
                s.sendJson(Opcode.APP_POLICY, payload(p.getMode(), list(p.getProcesses()), p.getMessage())));
    }

    /** Đổi phòng máy: phòng mới CHƯA từng cấu hình → gửi {"mode":"OFF"} (phòng có cấu hình đã được StateRestorer gửi). */
    public void sendOffIfUnconfigured(ClientSession s, Integer roomId) {
        if (!policies.existsById(roomId)) s.sendJson(Opcode.APP_POLICY, payload(AppPolicyMode.OFF, List.of(), null));
    }

    /** APP_BLOCKED (0x0061): validate, rate-limit 30/máy/phút, lưu, publish /topic/app-blocks. @return dto đã lưu hoặc null. */
    public AppBlockDto onBlocked(ClientSession session, JsonNode body) {
        Integer computerId = session.computerId();
        if (computerId == null) return null;
        String name = body.path("processName").asText("").trim().toLowerCase(Locale.ROOT);
        if (!PROCESS_NAME.matcher(name).matches()) {
            log.warn("APP_BLOCKED từ {}: processName không hợp lệ '{}' – bỏ qua", session.describe(), truncate(name, 80));
            return null;
        }
        AppBlockAction action;
        try {
            action = AppBlockAction.valueOf(body.path("action").asText("").trim().toUpperCase(Locale.ROOT));
        } catch (IllegalArgumentException e) {
            log.warn("APP_BLOCKED từ {}: action không hợp lệ – bỏ qua", session.describe());
            return null;
        }
        if (!blockLimiter.tryAcquire(computerId)) {
            log.debug("APP_BLOCKED từ {} vượt {} gói/phút – bỏ qua", session.describe(), BLOCKS_PER_MINUTE);
            return null;
        }
        String title = body.hasNonNull("windowTitle") ? emptyToNull(truncate(body.get("windowTitle").asText().trim(), 200)) : null;
        String error = body.hasNonNull("error") ? emptyToNull(truncate(body.get("error").asText().trim(), 200)) : null;
        Integer roomId = session.roomId();
        AppBlockEvent saved = blocks.save(new AppBlockEvent(computerId, roomId, name, title, action, error));
        AppBlockDto dto = toDto(saved, session.computerName());
        publisher.send("/topic/app-blocks", roomId, dto);
        log.info("Agent {} đã chặn {} ({}{})", session.describe(), name, action, error == null ? "" : ": " + error);
        return dto;
    }

    public void forget(Integer computerId) {
        blockLimiter.forget(computerId);
    }

    // ------------------------------------------------------------------ helpers

    private PolicyDto toDto(AppPolicy p) {
        String by = p.getUpdatedBy() == null ? null : users.findById(p.getUpdatedBy()).map(User::getUsername).orElse(null);
        return new PolicyDto(p.getRoomId(), p.getMode().name(), list(p.getProcesses()), p.getMessage(), p.getUpdatedAt(), by);
    }

    private static AppBlockDto toDto(AppBlockEvent e, String computerName) {
        return new AppBlockDto(e.getId(), e.getComputerId(), computerName, e.getRoomId(), e.getProcessName(), e.getWindowTitle(),
                e.getAction().name(), e.getError(), e.getCreatedAt());
    }

    private Map<Integer, String> computerNames(Collection<Integer> ids) {
        if (ids.isEmpty()) return Map.of();
        return computers.findAllById(ids).stream().collect(Collectors.toMap(Computer::getId, Computer::getComputerName));
    }

    static List<String> list(JsonNode arr) {
        if (arr == null || !arr.isArray()) return List.of();
        List<String> out = new ArrayList<>();
        arr.forEach(x -> out.add(x.asText()));
        return out;
    }

    private static String truncate(String s, int n) {
        return s == null || s.length() <= n ? s : s.substring(0, n);
    }

    private static String emptyToNull(String s) {
        return s == null || s.isEmpty() ? null : s;
    }
}
