package vn.edu.vku.labmaster.service;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.node.ArrayNode;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.data.domain.PageRequest;
import org.springframework.stereotype.Service;
import vn.edu.vku.labmaster.dto.ApiException;
import vn.edu.vku.labmaster.dto.AppPolicyDtos.AppBlockDto;
import vn.edu.vku.labmaster.dto.AppPolicyDtos.ExceptionDto;
import vn.edu.vku.labmaster.dto.AppPolicyDtos.ExceptionItem;
import vn.edu.vku.labmaster.dto.AppPolicyDtos.ExceptionsRequest;
import vn.edu.vku.labmaster.dto.AppPolicyDtos.PolicyDto;
import vn.edu.vku.labmaster.dto.AppPolicyDtos.PolicyRequest;
import vn.edu.vku.labmaster.entity.AppBlockAction;
import vn.edu.vku.labmaster.entity.AppBlockEvent;
import vn.edu.vku.labmaster.entity.AppPolicy;
import vn.edu.vku.labmaster.entity.AppPolicyException;
import vn.edu.vku.labmaster.entity.AppPolicyMode;
import vn.edu.vku.labmaster.entity.Computer;
import vn.edu.vku.labmaster.entity.User;
import vn.edu.vku.labmaster.repository.AppBlockEventRepository;
import vn.edu.vku.labmaster.repository.AppPolicyExceptionRepository;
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
    /** v1.13 – ngoại lệ theo máy (docs/03 18.6). */
    public static final int MAX_EXCEPTIONS = 100;
    public static final int MAX_EXTRA_PROCESSES = 50;
    public static final int MAX_EXCEPTION_NOTE = 100;

    /** Chính sách đã chuẩn hóa (dùng chung cho REST và lịch FOCUS_ON). */
    public record Normalized(AppPolicyMode mode, List<String> processes, String message) {}

    /** v1.13 – 1 ngoại lệ đã chuẩn hóa (extraProcesses rỗng = miễn). */
    public record NormalizedException(Integer computerId, List<String> extraProcesses, String note) {}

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
    private ActivityLog activity;

    /** v1.13 (setter – giữ constructor): ngoại lệ theo máy. null (test cũ) → không có ngoại lệ. */
    private AppPolicyExceptionRepository exceptions;

    @org.springframework.beans.factory.annotation.Autowired
    public void setV113(AppPolicyExceptionRepository exceptions) {
        this.exceptions = exceptions;
    }

    /** v1.12 (setter – giữ test cũ): APP_BLOCKED vào dòng thời gian của máy (docs/05 Mục 12). */
    @org.springframework.beans.factory.annotation.Autowired
    public void setV112(ActivityLog activity) {
        this.activity = activity;
    }

    /** Constructor cho Spring – BẮT BUỘC @Autowired vì lớp có 2 constructor (thiếu → Server không khởi động được). */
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

    /**
     * v1.13 – chính sách hiệu lực của 1 máy (docs/03 18.6, thuần): phòng OFF → OFF; không có ngoại lệ (null) → chính
     * sách phòng; máy miễn (extra rỗng) → OFF; BLACKLIST → danh sách phòng TRỪ extra; WHITELIST → danh sách phòng CỘNG extra.
     */
    public static Normalized effectiveFor(Normalized roomPolicy, List<String> extraProcesses) {
        if (roomPolicy == null || roomPolicy.mode() == AppPolicyMode.OFF) {
            return new Normalized(AppPolicyMode.OFF, roomPolicy == null ? List.of() : roomPolicy.processes(),
                    roomPolicy == null ? null : roomPolicy.message());
        }
        if (extraProcesses == null) return roomPolicy;
        if (extraProcesses.isEmpty()) return new Normalized(AppPolicyMode.OFF, roomPolicy.processes(), roomPolicy.message());
        Set<String> extra = new HashSet<>();
        extraProcesses.forEach(x -> extra.add(x.toLowerCase(Locale.ROOT)));
        LinkedHashSet<String> out = new LinkedHashSet<>();
        if (roomPolicy.mode() == AppPolicyMode.BLACKLIST) {
            for (String p : roomPolicy.processes()) if (!extra.contains(p.toLowerCase(Locale.ROOT))) out.add(p);
        } else {
            out.addAll(roomPolicy.processes());
            for (String x : extraProcesses) out.add(x.toLowerCase(Locale.ROOT));
        }
        return new Normalized(roomPolicy.mode(), List.copyOf(out), roomPolicy.message());
    }

    /** Như {@link #effectiveFor(Normalized, List)} với entity (null = máy không có ngoại lệ). */
    public static Normalized effectiveFor(Normalized roomPolicy, AppPolicyException exception) {
        return effectiveFor(roomPolicy, exception == null ? null : list(exception.getExtraProcesses()));
    }

    /**
     * v1.13 – kiểm tra + chuẩn hóa body PUT /app-policy/exceptions (thuần): tối đa 100 máy, máy phải thuộc phòng
     * ({@code roomComputerIds}), không lặp máy, tên ứng dụng chuẩn hóa như Mục 10.2 (≤ 50 / máy), ghi chú ≤ 100 ký tự.
     */
    public static List<NormalizedException> normalizeExceptions(ExceptionsRequest req, Set<Integer> roomComputerIds) {
        if (req == null || req.exceptions() == null) throw ApiException.badRequest("Thiếu danh sách exceptions");
        if (req.exceptions().size() > MAX_EXCEPTIONS) throw ApiException.badRequest("Tối đa " + MAX_EXCEPTIONS + " máy ngoại lệ");
        List<NormalizedException> out = new ArrayList<>();
        Set<Integer> seen = new HashSet<>();
        for (ExceptionItem it : req.exceptions()) {
            if (it == null || it.computerId() == null) throw ApiException.badRequest("Thiếu computerId trong ngoại lệ");
            Integer cid = it.computerId();
            if (!roomComputerIds.contains(cid)) throw ApiException.badRequest("Máy #" + cid + " không thuộc phòng này");
            if (!seen.add(cid)) throw ApiException.badRequest("Máy #" + cid + " bị lặp trong danh sách ngoại lệ");
            List<String> extra = normalizeProcesses(it.extraProcesses());
            if (extra.size() > MAX_EXTRA_PROCESSES) {
                throw ApiException.badRequest("Tối đa " + MAX_EXTRA_PROCESSES + " ứng dụng cho 1 máy ngoại lệ (máy #" + cid + ")");
            }
            String note = it.note() == null || it.note().isBlank() ? null : it.note().trim();
            if (note != null && note.length() > MAX_EXCEPTION_NOTE) {
                throw ApiException.badRequest("Ghi chú ngoại lệ tối đa " + MAX_EXCEPTION_NOTE + " ký tự");
            }
            out.add(new NormalizedException(cid, extra, note));
        }
        return out;
    }

    // ------------------------------------------------------------------ REST

    public PolicyDto get(Integer roomId) {
        return policies.findById(roomId).map(this::toDto)
                .orElseGet(() -> new PolicyDto(roomId, AppPolicyMode.OFF.name(), List.of(), null, null, null,
                        exceptionDtos(roomId)));
    }

    /**
     * v1.13 – thay thế toàn bộ ngoại lệ của phòng (máy phải thuộc phòng) rồi gửi APP_POLICY hiệu lực tới mọi máy online
     * của phòng (trong lock phòng – phòng chưa từng cấu hình thì không gửi). Audit APP_POLICY_EXCEPTIONS.
     */
    public PolicyDto updateExceptions(Integer roomId, ExceptionsRequest req, Integer actorId) {
        if (exceptions == null) throw new IllegalStateException("Chưa cấu hình kho ngoại lệ");
        List<NormalizedException> list = normalizeExceptions(req, roomComputerIds(roomId));
        int[] sent = {0};
        roomLocks.run(roomId, () -> {
            // kiểm lại trong lock: máy có thể vừa bị chuyển phòng
            Set<Integer> now = roomComputerIds(roomId);
            for (NormalizedException e : list) {
                if (!now.contains(e.computerId())) throw ApiException.badRequest("Máy #" + e.computerId() + " không thuộc phòng này");
            }
            exceptions.deleteByRoomId(roomId);
            LocalDateTime ts = LocalDateTime.now().truncatedTo(ChronoUnit.MICROS);
            List<AppPolicyException> rows = new ArrayList<>();
            for (NormalizedException e : list) {
                AppPolicyException x = new AppPolicyException(roomId, e.computerId());
                ArrayNode arr = Json.MAPPER.createArrayNode();
                e.extraProcesses().forEach(arr::add);
                x.setExtraProcesses(arr);
                x.setNote(e.note());
                x.setUpdatedBy(actorId);
                x.setUpdatedAt(ts);
                rows.add(x);
            }
            if (!rows.isEmpty()) exceptions.saveAll(rows);
            AppPolicy p = policies.findById(roomId).orElse(null);
            if (p != null) sent[0] = sendRoom(roomId, normalized(p), byComputer(rows));
        });
        long exempt = list.stream().filter(e -> e.extraProcesses().isEmpty()).count();
        audit.log(actorId, null, "APP_POLICY_EXCEPTIONS", "roomId=" + roomId + ", n=" + list.size() + ", exempt=" + exempt);
        log.info("Ngoại lệ chế độ tập trung phòng {}: {} máy ({} miễn) → gửi APP_POLICY {} máy", roomId, list.size(), exempt, sent[0]);
        PolicyDto dto = get(roomId);
        publisher.send("/topic/rooms/" + roomId + "/app-policy", roomId, dto);
        return dto;
    }

    private Set<Integer> roomComputerIds(Integer roomId) {
        Set<Integer> ids = new HashSet<>();
        computers.findByRoomIdOrderByComputerNameAsc(roomId).forEach(c -> ids.add(c.getId()));
        return ids;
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
            sent[0] = sendRoom(roomId, n, roomExceptions(roomId)); // v1.13: chính sách hiệu lực từng máy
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
        policies.findById(roomId).ifPresent(p -> {
            // v1.13: chính sách hiệu lực của chính máy này (đã áp ngoại lệ)
            AppPolicyException ex = exceptions == null || s.computerId() == null ? null
                    : exceptions.findByRoomIdAndComputerId(roomId, s.computerId()).orElse(null);
            Normalized eff = effectiveFor(normalized(p), ex);
            s.sendJson(Opcode.APP_POLICY, payload(eff.mode(), eff.processes(), eff.message()));
        });
    }

    /** v1.13: máy chuyển phòng → xóa ngoại lệ của máy ở phòng cũ (gọi trong lock phòng cũ). */
    public void onComputerMoved(Integer computerId, Integer fromRoomId) {
        if (exceptions == null || computerId == null || fromRoomId == null) return;
        try {
            exceptions.deleteOne(fromRoomId, computerId);
        } catch (Exception e) {
            log.warn("Không xóa được ngoại lệ ứng dụng của máy #{} ở phòng {}: {}", computerId, fromRoomId, e.toString());
        }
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
        if (activity != null) activity.record(session, vn.edu.vku.labmaster.entity.ActivityType.APP_BLOCKED, vn.edu.vku.labmaster.entity.ActivitySeverity.INFO, name + " · " + action);
        log.info("Agent {} đã chặn {} ({}{})", session.describe(), name, action, error == null ? "" : ": " + error);
        return dto;
    }

    public void forget(Integer computerId) {
        blockLimiter.forget(computerId);
    }

    // ------------------------------------------------------------------ helpers

    private PolicyDto toDto(AppPolicy p) {
        String by = p.getUpdatedBy() == null ? null : users.findById(p.getUpdatedBy()).map(User::getUsername).orElse(null);
        return new PolicyDto(p.getRoomId(), p.getMode().name(), list(p.getProcesses()), p.getMessage(), p.getUpdatedAt(), by,
                exceptionDtos(p.getRoomId()));
    }

    /** Gửi APP_POLICY hiệu lực tới từng máy online của phòng (gọi trong lock phòng). @return số máy gửi được. */
    private int sendRoom(Integer roomId, Normalized n, Map<Integer, AppPolicyException> ex) {
        int sent = 0;
        Map<Normalized, byte[]> cache = new HashMap<>();
        for (ClientSession cs : registry.inRoom(roomId)) {
            Normalized eff = effectiveFor(n, cs.computerId() == null ? null : ex.get(cs.computerId()));
            byte[] body = cache.computeIfAbsent(eff, e -> Json.bytes(payload(e.mode(), e.processes(), e.message())));
            if (cs.send(Opcode.APP_POLICY, body)) sent++;
        }
        return sent;
    }

    /** Chính sách phòng đang lưu (dùng chung với báo cáo thời gian dùng ứng dụng – 18.5). */
    public Optional<Normalized> roomPolicy(Integer roomId) {
        return policies.findById(roomId).map(AppPolicyService::normalized);
    }

    private static Normalized normalized(AppPolicy p) {
        return new Normalized(p.getMode(), list(p.getProcesses()), p.getMessage());
    }

    private Map<Integer, AppPolicyException> roomExceptions(Integer roomId) {
        return exceptions == null ? Map.of() : byComputer(exceptions.findByRoomId(roomId));
    }

    private static Map<Integer, AppPolicyException> byComputer(List<AppPolicyException> list) {
        Map<Integer, AppPolicyException> m = new HashMap<>();
        for (AppPolicyException e : list) m.put(e.getComputerId(), e);
        return m;
    }

    /** Ngoại lệ của phòng, sắp theo tên máy. */
    private List<ExceptionDto> exceptionDtos(Integer roomId) {
        if (exceptions == null) return List.of();
        List<AppPolicyException> list = exceptions.findByRoomId(roomId);
        if (list == null || list.isEmpty()) return List.of();
        Map<Integer, String> names = computerNames(list.stream().map(AppPolicyException::getComputerId).collect(Collectors.toSet()));
        return list.stream()
                .map(e -> {
                    List<String> extra = list(e.getExtraProcesses());
                    return new ExceptionDto(e.getComputerId(), names.getOrDefault(e.getComputerId(), "#" + e.getComputerId()),
                            extra, e.getNote(), extra.isEmpty());
                })
                .sorted(Comparator.comparing(ExceptionDto::computerName, String.CASE_INSENSITIVE_ORDER))
                .toList();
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
