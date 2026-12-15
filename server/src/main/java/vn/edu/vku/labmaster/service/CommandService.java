package vn.edu.vku.labmaster.service;

import com.fasterxml.jackson.databind.JsonNode;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import vn.edu.vku.labmaster.dto.ApiException;
import vn.edu.vku.labmaster.dto.ComputerDtos.CommandRequest;
import vn.edu.vku.labmaster.dto.ComputerDtos.CommandResult;
import vn.edu.vku.labmaster.dto.ComputerDtos.KillResult;
import vn.edu.vku.labmaster.dto.ComputerDtos.ProcessInfo;
import vn.edu.vku.labmaster.entity.Computer;
import vn.edu.vku.labmaster.entity.ComputerStatus;
import vn.edu.vku.labmaster.repository.ComputerRepository;
import vn.edu.vku.labmaster.repository.ComputerRoomRepository;
import vn.edu.vku.labmaster.security.AuthUser;
import vn.edu.vku.labmaster.security.RoomAccessService;
import vn.edu.vku.labmaster.tcp.ClientSession;
import vn.edu.vku.labmaster.tcp.Opcode;
import vn.edu.vku.labmaster.tcp.PendingRequests;
import vn.edu.vku.labmaster.tcp.SessionRegistry;
import vn.edu.vku.labmaster.websocket.ComputerStatusPublisher;

import java.time.Instant;
import java.time.LocalDateTime;
import java.time.ZoneId;
import java.util.*;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.ExecutionException;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.TimeoutException;
import java.util.stream.Collectors;

/** Lệnh khóa/mở/khởi động lại/tắt máy/nhắn tin/Wake-on-LAN và Task Manager từ xa (docs/03 Mục 2.3–2.5). */
@Service
public class CommandService {

    private static final Logger log = LoggerFactory.getLogger(CommandService.class);
    private static final long AGENT_TIMEOUT_SECONDS = 5;
    /** v1.7: đếm ngược mặc định / tối thiểu (như Agent cũ dùng {@code shutdown /t 5}) và tối đa trước REBOOT / SHUTDOWN. */
    public static final int DEFAULT_POWER_DELAY = 5;
    public static final int MAX_POWER_DELAY = 600;
    public static final Set<String> MESSAGE_LEVELS = Set.of("INFO", "WARNING", "URGENT");

    private final ComputerRepository computers;
    private final ComputerService computerService;
    private final SessionRegistry registry;
    private final RoomLocks roomLocks;
    private final ComputerStatusPublisher publisher;
    private final AuditService audit;
    private final PendingRequests pending;
    private final vn.edu.vku.labmaster.repository.UserRepository users;
    private final ComputerRoomRepository rooms;
    private final WakeOnLanService wol;
    private final RoomAccessService access;
    private final LockTimers lockTimers;
    private final PowerTracker power;
    private final MessageReceipts receipts;
    private final ComputerEventService events;
    private MessageService messages;

    /** v1.11 (setter – giữ test cũ): lưu tin SEND_MESSAGE vào bảng messages cho từng máy đã gửi được. */
    @org.springframework.beans.factory.annotation.Autowired
    public void setV111(MessageService messages) {
        this.messages = messages;
    }

    private ActivityLog activity;

    /** v1.12 (setter – giữ test cũ): LOCK / UNLOCK vào dòng thời gian của máy. */
    @org.springframework.beans.factory.annotation.Autowired
    public void setV112(ActivityLog activity) {
        this.activity = activity;
    }

    public CommandService(ComputerRepository computers, ComputerService computerService, SessionRegistry registry,
                          RoomLocks roomLocks, ComputerStatusPublisher publisher, AuditService audit,
                          PendingRequests pending, vn.edu.vku.labmaster.repository.UserRepository users,
                          ComputerRoomRepository rooms, WakeOnLanService wol, RoomAccessService access,
                          LockTimers lockTimers, PowerTracker power, MessageReceipts receipts, ComputerEventService events) {
        this.access = access;
        this.lockTimers = lockTimers;
        this.power = power;
        this.receipts = receipts;
        this.events = events;
        this.computers = computers;
        this.computerService = computerService;
        this.registry = registry;
        this.roomLocks = roomLocks;
        this.publisher = publisher;
        this.audit = audit;
        this.pending = pending;
        this.users = users;
        this.rooms = rooms;
        this.wol = wol;
    }

    public CommandResult dispatch(CommandRequest req, AuthUser user) {
        return dispatch(req, user, null);
    }

    /** @param auditTag v1.6: thêm vào details của mỗi dòng audit (vd. {@code schedule=#3} khi chạy từ lịch hẹn giờ). */
    public CommandResult dispatch(CommandRequest req, AuthUser user, String auditTag) {
        return dispatch(req, user, auditTag, null);
    }

    /**
     * v1.11 – 16.3 {@code POST /computers/{id}/messages}: như SEND_MESSAGE cho đúng 1 máy (gửi được cả khi IN_EXAM).
     * Máy offline / gửi lỗi → 409 COMPUTER_OFFLINE. @return messageId.
     */
    public String sendMessage(Computer c, String body, String level, String replyTo, AuthUser user) {
        computerService.requireOnline(c);
        CommandResult r = dispatch(new CommandRequest(List.of(c.getId()), "SEND_MESSAGE", body, null, null, null, level),
                user, null, replyTo);
        if (r.dispatched().isEmpty()) {
            throw ApiException.conflict("COMPUTER_OFFLINE", "Máy " + c.getComputerName() + " đang offline");
        }
        return r.messageId();
    }

    /** @param replyTo v1.11: messageId của tin STUDENT đang trả lời (chỉ SEND_MESSAGE, lưu vào messages.reply_to). */
    private CommandResult dispatch(CommandRequest req, AuthUser user, String auditTag, String replyTo) {
        if (req == null || req.targetComputerIds() == null || req.targetComputerIds().isEmpty()) {
            throw ApiException.badRequest("targetComputerIds không được rỗng");
        }
        String command = req.command() == null ? "" : req.command().trim().toUpperCase(Locale.ROOT);
        if ("WAKE_ON_LAN".equals(command)) return wakeOnLan(req, user, auditTag);
        if ("CANCEL_POWER".equals(command)) return cancelPower(req, user, auditTag);
        int opcode = switch (command) {
            case "LOCK_SCREEN" -> Opcode.LOCK_MACHINE;
            case "UNLOCK_SCREEN" -> Opcode.UNLOCK_MACHINE;
            case "REBOOT" -> Opcode.REBOOT;
            case "SHUTDOWN" -> Opcode.SHUTDOWN;
            case "LOGOFF" -> Opcode.LOGOFF; // v1.19 – đăng xuất phiên Windows, đếm ngược + hủy như REBOOT / SHUTDOWN
            case "SEND_MESSAGE" -> Opcode.SHOW_MESSAGE;
            default -> throw ApiException.badRequest("command không hợp lệ: " + req.command());
        };
        boolean isLockCmd = opcode == Opcode.LOCK_MACHINE || opcode == Opcode.UNLOCK_MACHINE;
        boolean isMessage = opcode == Opcode.SHOW_MESSAGE;
        boolean isPower = opcode == Opcode.REBOOT || opcode == Opcode.SHUTDOWN || opcode == Opcode.LOGOFF;
        // v1.19+: giảng viên được ĐĂNG XUẤT máy trong phòng mình (cuối buổi); khởi động lại / tắt máy vẫn chỉ ADMIN
        if (isPower && opcode != Opcode.LOGOFF && !user.isAdmin()) {
            throw ApiException.forbidden("Chỉ quản trị viên được khởi động lại / tắt máy");
        }
        String message = req.message() == null || req.message().isBlank() ? null : req.message().trim();
        int duration = 15;
        String level = "INFO";
        Integer lockMinutes = null;
        int delay = DEFAULT_POWER_DELAY;
        if (isMessage) {
            // SEND_MESSAGE (v1.2 – docs/03 Mục 2.3): nội dung bắt buộc 1–500 ký tự, thời gian hiện 5–120 s
            if (message == null || message.length() > 500) throw ApiException.badRequest("Nội dung tin nhắn bắt buộc, tối đa 500 ký tự");
            if (req.durationSeconds() != null) {
                if (req.durationSeconds() < 5 || req.durationSeconds() > 120) throw ApiException.badRequest("durationSeconds phải từ 5 đến 120");
                duration = req.durationSeconds();
            }
            // v1.7: mức tin nhắn – URGENT ở lại tới khi sinh viên bấm "Đã hiểu"
            if (req.level() != null && !req.level().isBlank()) {
                level = req.level().trim().toUpperCase(Locale.ROOT);
                if (!MESSAGE_LEVELS.contains(level)) throw ApiException.badRequest("level phải là INFO, WARNING hoặc URGENT");
            }
        } else {
            if (message != null && message.length() > 200) throw ApiException.badRequest("message tối đa 200 ký tự");
            if (opcode != Opcode.LOCK_MACHINE && !isPower) message = null;
        }
        if (opcode == Opcode.LOCK_MACHINE && req.durationMinutes() != null) {
            // v1.7: khóa có thời hạn – Server tự mở khóa khi hết hạn
            if (req.durationMinutes() < LockTimers.MIN_MINUTES || req.durationMinutes() > LockTimers.MAX_MINUTES) {
                throw ApiException.badRequest("durationMinutes phải từ " + LockTimers.MIN_MINUTES + " đến " + LockTimers.MAX_MINUTES);
            }
            lockMinutes = req.durationMinutes();
        }
        if (isPower && req.delaySeconds() != null) {
            // v1.7: đếm ngược để sinh viên kịp lưu bài; tối thiểu 5 s (như trước), tối đa 10 phút
            if (req.delaySeconds() < 0 || req.delaySeconds() > MAX_POWER_DELAY) {
                throw ApiException.badRequest("delaySeconds phải từ 0 đến " + MAX_POWER_DELAY);
            }
            delay = Math.max(DEFAULT_POWER_DELAY, req.delaySeconds());
        }

        Set<Integer> ids = new LinkedHashSet<>(req.targetComputerIds());
        if (ids.contains(null)) throw ApiException.badRequest("targetComputerIds chứa giá trị null");
        List<Computer> targets = computers.findAllById(ids);
        if (targets.size() != ids.size()) {
            Set<Integer> found = targets.stream().map(Computer::getId).collect(Collectors.toSet());
            ids.removeAll(found);
            throw ApiException.badRequest("Không tồn tại máy: " + ids);
        }
        // v1.5: MỌI máy đích phải thuộc phòng được phân công; 1 máy sai → 403 cả yêu cầu, chưa gửi/ghi gì
        access.requireComputers(user, targets);
        if (opcode == Opcode.LOGOFF && !user.isAdmin()) requireNoAdminPower(targets);

        // Ý định khóa luôn được lưu cho MỌI máy (kể cả offline / đang thi) → áp dụng khi kết nối lại / hết thi
        if (isLockCmd) {
            computers.setLockIntent(ids, opcode == Opcode.LOCK_MACHINE, message);
            lockTimers.cancel(ids); // khóa / mở tay thay thế hẹn tự mở khóa cũ
        }
        Instant autoUnlockAt = null;
        if (lockMinutes != null) {
            final int minutes = lockMinutes;
            autoUnlockAt = lockTimers.schedule(ids, minutes, remaining -> autoUnlock(remaining, user, minutes));
        }

        List<Integer> dispatched = Collections.synchronizedList(new ArrayList<>());
        List<Integer> offline = Collections.synchronizedList(new ArrayList<>());
        List<Integer> inExam = Collections.synchronizedList(new ArrayList<>());
        String from = (isMessage || isPower || opcode == Opcode.LOCK_MACHINE)
                ? users.findById(user.id()).map(u -> u.getFullName()).orElse(user.username()) : null;
        String messageId = isMessage ? receipts.register(ids) : null;
        byte[] payload;
        if (isMessage) {
            Map<String, Object> p = new LinkedHashMap<>();
            p.put("message", message);
            p.put("from", from);
            p.put("durationSeconds", duration);
            p.put("messageId", messageId);
            p.put("level", level);
            if (user.isAdmin()) p.put("audience", vn.edu.vku.labmaster.entity.ChatMessage.AUDIENCE_ADMIN); // v1.22: hội thoại với quản trị viên
            payload = vn.edu.vku.labmaster.tcp.Json.bytes(p);
        } else if (opcode == Opcode.LOCK_MACHINE) {
            payload = vn.edu.vku.labmaster.tcp.Json.bytes(lockPayload(message, from, lockMinutes == null ? null : lockMinutes * 60));
        } else if (isPower) {
            Map<String, Object> p = new LinkedHashMap<>();
            p.put("delaySeconds", delay);
            p.put("from", from);
            if (message != null) p.put("message", message);
            payload = vn.edu.vku.labmaster.tcp.Json.bytes(p);
        } else {
            payload = null;
        }
        final String msg = message == null ? null : (message.length() > 200 ? message.substring(0, 200) : message);
        final String detail = isPower ? joinDetail(msg, "delay=" + delay + "s")
                : lockMinutes != null ? joinDetail(msg, "autoUnlock=" + lockMinutes + "m")
                : isMessage && !"INFO".equals(level) ? joinDetail(msg, "level=" + level)
                : msg;
        final LocalDateTime unlockAtLocal = autoUnlockAt == null ? null : LocalDateTime.ofInstant(autoUnlockAt, ZoneId.systemDefault());
        final Integer minutesForAudit = lockMinutes;
        final int powerDelay = delay;
        List<Computer> powerScheduled = Collections.synchronizedList(new ArrayList<>());

        // Nhóm theo phòng, lấy LẦN LƯỢT từng lock (không giữ 2 lock cùng lúc)
        Map<Integer, List<Computer>> byRoom = targets.stream()
                .collect(Collectors.groupingBy(Computer::getRoomId, TreeMap::new, Collectors.toList()));
        byRoom.forEach((roomId, list) -> roomLocks.run(roomId, () -> {
            for (Computer t : list) {
                Computer c = computers.findById(t.getId()).orElse(t); // đọc status mới nhất trong lock
                ClientSession s = registry.get(c.getId());
                if (s == null || s.isClosed()) {
                    offline.add(c.getId());
                    if (isLockCmd) {
                        audit.log(user.id(), c.getId(), command, tag(joinDetail("OFFLINE – áp dụng khi máy kết nối lại",
                                minutesForAudit == null ? null : "autoUnlock=" + minutesForAudit + "m"), auditTag));
                        // v1.8.4: máy đang tắt – báo ngay cho mọi Admin App để thẻ hiện "Sẽ khóa khi bật" / bỏ hẹn khóa
                        publisher.publishStatus(c, ComputerStatus.OFFLINE, c.getRoomId(),
                                Map.of("lockRequested", opcode == Opcode.LOCK_MACHINE));
                    }
                    continue;
                }
                if (c.getStatus() == ComputerStatus.IN_EXAM && !isMessage) { // tin nhắn vẫn gửi cho máy đang thi
                    inExam.add(c.getId());
                    continue;
                }
                boolean ok = payload == null ? s.send(opcode) : s.send(opcode, payload);
                if (!ok) {
                    offline.add(c.getId());
                    continue;
                }
                dispatched.add(c.getId());
                if (isLockCmd) {
                    ComputerStatus st = opcode == Opcode.LOCK_MACHINE ? ComputerStatus.LOCKED : ComputerStatus.ONLINE;
                    computers.setStatus(c.getId(), st);
                    if (activity != null) activity.record(c, opcode == Opcode.LOCK_MACHINE // v1.12: dòng thời gian
                            ? vn.edu.vku.labmaster.entity.ActivityType.LOCK : vn.edu.vku.labmaster.entity.ActivityType.UNLOCK,
                            vn.edu.vku.labmaster.entity.ActivitySeverity.INFO, user.username());
                    publisher.publishStatus(c, st, c.getRoomId(),
                            st == ComputerStatus.LOCKED && unlockAtLocal != null ? Map.of("autoUnlockAt", unlockAtLocal) : null);
                }
                if (isPower) {
                    power.put(c.getId(), command, powerDelay);
                    powerScheduled.add(c);
                }
                audit.log(user.id(), c.getId(), command, tag(detail, auditTag));
            }
        }));
        // v1.11: lưu tin cho từng máy ĐÃ gửi được (cùng messageId) + đẩy /topic/rooms/{roomId}/messages NEW
        if (isMessage && messages != null && !dispatched.isEmpty()) {
            Set<Integer> sentIds = new HashSet<>(dispatched);
            List<Computer> recipients = targets.stream().filter(t -> sentIds.contains(t.getId())).toList();
            try {
                messages.recordTeacher(messageId, recipients, user.id(), from, level, message, replyTo,
                        user.isAdmin() ? vn.edu.vku.labmaster.entity.ChatMessage.AUDIENCE_ADMIN
                                : vn.edu.vku.labmaster.entity.ChatMessage.AUDIENCE_TEACHER); // v1.22
            } catch (Exception e) {
                log.warn("Không lưu được tin nhắn {}: {}", messageId, e.toString());
            }
        }
        LocalDateTime executeAt = null;
        for (Computer c : powerScheduled) {
            PowerTracker.Pending p = power.get(c.getId()).orElse(null);
            if (p == null) continue;
            executeAt = p.executeAtLocal();
            Map<String, Object> extra = new LinkedHashMap<>();
            extra.put("action", command);
            extra.put("delaySeconds", powerDelay);
            extra.put("executeAt", executeAt);
            events.publish("POWER_SCHEDULED", c, extra);
        }

        String summary = String.format("Dispatched to %d computers, %d offline, %d in exam",
                dispatched.size(), offline.size(), inExam.size());
        log.info("{} bởi {}: {}{}", command, user.username(), summary,
                lockMinutes != null ? " (tự mở khóa sau " + lockMinutes + " phút)" : isPower ? " (đếm ngược " + delay + " s)" : "");
        return new CommandResult(true, sorted(dispatched), sorted(offline), sorted(inExam), summary, List.of(),
                unlockAtLocal, executeAt, messageId);
    }

    /** LOCK_MACHINE (docs/01 §3): message tùy chọn, v1.7 thêm from (họ tên giáo viên) và autoUnlockSeconds. */
    public static Map<String, Object> lockPayload(String message, String from, Integer autoUnlockSeconds) {
        Map<String, Object> p = new LinkedHashMap<>();
        if (message != null) p.put("message", message);
        if (from != null) p.put("from", from);
        if (autoUnlockSeconds != null) p.put("autoUnlockSeconds", autoUnlockSeconds);
        return p;
    }

    /**
     * v1.19+: giảng viên không được ghi đè / hủy lệnh khởi động lại / tắt máy của quản trị viên – nếu máy nào đang chờ
     * REBOOT / SHUTDOWN thì 403 cả yêu cầu (chưa gửi gì).
     */
    private void requireNoAdminPower(List<Computer> targets) {
        for (Computer c : targets) {
            String a = power.get(c.getId()).map(PowerTracker.Pending::action).orElse(null);
            if (a != null && !"LOGOFF".equals(a)) {
                throw ApiException.forbidden("Máy " + c.getComputerName() + " đang chờ "
                        + ("REBOOT".equals(a) ? "khởi động lại" : "tắt máy") + " do quản trị viên đặt – chỉ quản trị viên được đổi / hủy");
            }
        }
    }

    /** "a, b" bỏ phần null. */
    static String joinDetail(String a, String b) {
        if (a == null) return b;
        return b == null ? a : a + ", " + b;
    }

    /** Hết hạn khóa có thời hạn → mở khóa thay mặt giáo viên đã khóa (mất quyền phòng → bỏ, ghi log). */
    private void autoUnlock(Set<Integer> ids, AuthUser user, int minutes) {
        try {
            dispatch(new CommandRequest(List.copyOf(ids), "UNLOCK_SCREEN", null), user, "AUTO, sau " + minutes + " phút");
        } catch (Exception e) {
            log.warn("Tự mở khóa {} máy sau {} phút thất bại: {}", ids.size(), minutes, e.toString());
        }
    }

    /**
     * v1.7 CANCEL_POWER (ADMIN; v1.19+: giảng viên hủy được lệnh LOGOFF): hủy REBOOT / SHUTDOWN (v1.19: cả LOGOFF) đang đếm ngược – gửi 0x0035 tới máy còn online (Agent chạy
     * {@code shutdown /a}). Máy đã offline (có thể đã tắt) → skippedOffline.
     */
    private CommandResult cancelPower(CommandRequest req, AuthUser user, String auditTag) {
        List<Computer> targets = requireTargets(req.targetComputerIds());
        access.requireComputers(user, targets);
        // v1.19+: giảng viên chỉ hủy được lệnh ĐĂNG XUẤT đang chờ; máy đang chờ khởi động lại / tắt (ADMIN đặt) hoặc
        // không có lệnh nào đang chờ → 403 cả yêu cầu (CANCEL_POWER chạy shutdown /a – không cho giảng viên gửi tùy ý)
        if (!user.isAdmin()) {
            requireNoAdminPower(targets);
            for (Computer c : targets) {
                if (power.get(c.getId()).isEmpty()) {
                    throw ApiException.forbidden("Máy " + c.getComputerName() + " không có lệnh đăng xuất nào đang chờ để hủy");
                }
            }
        }
        List<Integer> dispatched = new ArrayList<>();
        List<Integer> offline = new ArrayList<>();
        for (Computer c : targets) {
            ClientSession s = registry.get(c.getId());
            String action = power.remove(c.getId()).map(PowerTracker.Pending::action).orElse(null);
            if (s == null || s.isClosed() || !s.send(Opcode.CANCEL_POWER)) {
                offline.add(c.getId());
                continue;
            }
            dispatched.add(c.getId());
            audit.log(user.id(), c.getId(), "CANCEL_POWER", tag(action == null ? null : "action=" + action, auditTag));
            Map<String, Object> extra = new LinkedHashMap<>();
            extra.put("action", action);
            events.publish("POWER_CANCELLED", c, extra);
        }
        String summary = String.format("Cancel sent to %d computers, %d offline", dispatched.size(), offline.size());
        log.info("CANCEL_POWER bởi {}: {}", user.username(), summary);
        return new CommandResult(true, sorted(dispatched), sorted(offline), List.of(), summary);
    }

    /**
     * WAKE_ON_LAN (v1.3, ANY): máy OFFLINE (không có phiên TCP) → gửi magic packet (dispatched);
     * máy đang online → skippedOnline. Lỗi gửi UDP → skippedOffline. Không cần lock phòng (không đổi trạng thái).
     */
    private static String tag(String details, String auditTag) {
        if (auditTag == null) return details;
        return details == null ? auditTag : details + ", " + auditTag;
    }

    private CommandResult wakeOnLan(CommandRequest req, AuthUser user, String auditTag) {
        List<Computer> targets = requireTargets(req.targetComputerIds());
        access.requireComputers(user, targets); // v1.5: cả yêu cầu, trước khi gửi magic packet nào
        Map<Integer, String> subnets = new HashMap<>();
        rooms.findAllById(targets.stream().map(Computer::getRoomId).collect(Collectors.toSet()))
                .forEach(r -> subnets.put(r.getId(), r.getIpSubnet()));
        List<Integer> dispatched = new ArrayList<>();
        List<Integer> failed = new ArrayList<>();
        List<Integer> online = new ArrayList<>();
        for (Computer c : targets) {
            if (registry.isOnline(c.getId())) {
                online.add(c.getId());
                continue;
            }
            String subnet = subnets.get(c.getRoomId());
            if (wol.wake(c.getMacAddress(), subnet)) {
                dispatched.add(c.getId());
                audit.log(user.id(), c.getId(), "WAKE_ON_LAN", tag("MAC=" + c.getMacAddress()
                        + (WakeOnLanService.directedBroadcast(subnet) == null ? "" : ", subnet=" + subnet), auditTag));
            } else {
                failed.add(c.getId());
            }
        }
        String summary = String.format("Wake-on-LAN sent to %d computers, %d already online, %d failed",
                dispatched.size(), online.size(), failed.size());
        log.info("WAKE_ON_LAN bởi {}: {}", user.username(), summary);
        return new CommandResult(true, sorted(dispatched), sorted(failed), List.of(), summary, sorted(online));
    }

    private List<Computer> requireTargets(List<Integer> requested) {
        if (requested == null || requested.isEmpty()) throw ApiException.badRequest("targetComputerIds không được rỗng");
        Set<Integer> ids = new LinkedHashSet<>(requested);
        if (ids.contains(null)) throw ApiException.badRequest("targetComputerIds chứa giá trị null");
        List<Computer> targets = computers.findAllById(ids);
        if (targets.size() != ids.size()) {
            Set<Integer> found = targets.stream().map(Computer::getId).collect(Collectors.toSet());
            ids.removeAll(found);
            throw ApiException.badRequest("Không tồn tại máy: " + ids);
        }
        return targets;
    }

    public List<ProcessInfo> processes(Integer computerId) {
        Computer c = computerService.require(computerId);
        JsonNode r = request(c, Opcode.GET_PROCESSES, new LinkedHashMap<>());
        List<ProcessInfo> out = new ArrayList<>();
        for (JsonNode p : r.path("processes")) {
            String title = p.path("windowTitle").isTextual() ? p.get("windowTitle").asText() : null;
            if (title != null && title.length() > 120) title = title.substring(0, 120);
            out.add(new ProcessInfo(p.path("pid").asLong(), p.path("processName").asText(), p.path("memoryMb").asDouble(),
                    p.path("cpuPercent").isNumber() ? Math.max(0, Math.min(100, p.get("cpuPercent").asDouble())) : null,
                    title, p.path("isProtected").asBoolean(false)));
        }
        return out;
    }

    public KillResult kill(Integer computerId, long pid, AuthUser user) {
        Computer c = computerService.require(computerId);
        Map<String, Object> body = new LinkedHashMap<>();
        body.put("pid", pid);
        JsonNode r = request(c, Opcode.KILL_PROCESS, body);
        boolean success = r.path("success").asBoolean(false);
        String message = r.path("message").asText(success ? "OK" : "UNKNOWN");
        audit.log(user.id(), c.getId(), "KILL_PROCESS", "pid=" + pid + " → " + message);
        return new KillResult(success, message);
    }

    /** Gửi yêu cầu kèm requestId, chờ phản hồi tối đa 5s (không giữ lock phòng). */
    private JsonNode request(Computer c, int opcode, Map<String, Object> body) {
        ClientSession s = computerService.requireOnline(c);
        String requestId = pending.newRequestId();
        Map<String, Object> payload = new LinkedHashMap<>();
        payload.put("requestId", requestId);
        payload.putAll(body);
        CompletableFuture<JsonNode> future = pending.register(requestId, c.getId());
        try {
            if (!s.sendJson(opcode, payload)) {
                throw ApiException.conflict("COMPUTER_OFFLINE", "Máy " + c.getComputerName() + " đang offline");
            }
            return future.get(AGENT_TIMEOUT_SECONDS, TimeUnit.SECONDS);
        } catch (TimeoutException e) {
            throw new ApiException(HttpStatus.GATEWAY_TIMEOUT, "AGENT_TIMEOUT",
                    "Máy " + c.getComputerName() + " không phản hồi trong " + AGENT_TIMEOUT_SECONDS + " giây");
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            throw new ApiException(HttpStatus.GATEWAY_TIMEOUT, "AGENT_TIMEOUT", "Bị hủy khi chờ Agent");
        } catch (ExecutionException e) {
            throw new ApiException(HttpStatus.GATEWAY_TIMEOUT, "AGENT_TIMEOUT", "Lỗi khi chờ Agent");
        } finally {
            pending.remove(requestId);
        }
    }

    private static List<Integer> sorted(List<Integer> l) {
        List<Integer> c = new ArrayList<>(l);
        Collections.sort(c);
        return c;
    }
}
