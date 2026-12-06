package vn.edu.vku.labmaster.security;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.support.TransactionSynchronization;
import org.springframework.transaction.support.TransactionSynchronizationManager;
import vn.edu.vku.labmaster.dto.ApiException;
import vn.edu.vku.labmaster.entity.Computer;
import vn.edu.vku.labmaster.entity.Exam;
import vn.edu.vku.labmaster.entity.Role;
import vn.edu.vku.labmaster.repository.ComputerRepository;
import vn.edu.vku.labmaster.repository.ComputerRoomRepository;
import vn.edu.vku.labmaster.repository.ExamRepository;
import vn.edu.vku.labmaster.repository.RoomAssignmentRepository;
import vn.edu.vku.labmaster.repository.UserRepository;
import vn.edu.vku.labmaster.service.AuditService;

import java.util.*;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.atomic.AtomicLong;
import java.util.function.LongSupplier;
import java.util.stream.Collectors;

/**
 * Nguồn sự thật DUY NHẤT cho phân quyền theo phòng (v1.5 – docs/07 Mục 6, docs/05 Mục 8).
 *
 * <p>v1.14 (ADR-018): ADMIN qua mọi kiểm phòng (đọc / giám sát / hỗ trợ kỹ thuật) nhưng thao tác GIẢNG DẠY bị chặn bằng
 * {@link #requireTeaching} (403 FORBIDDEN).
 *
 * <p>Quy tắc: ROLE_ADMIN → mọi phòng; ROLE_TEACHER → chỉ phòng có dòng {@code room_assignments}; user không còn tồn
 * tại → không phòng nào (fail-closed). Role và phân công luôn đọc từ DB (không tin claim JWT), giữ trong cache theo
 * userId để lọc chiều ra STOMP (thumbnails/remote tần số cao) là O(1).
 *
 * <p>Cache được xóa NGAY khi đổi phân công / đổi role / xóa user / xóa phòng ({@link #invalidate}, {@link
 * #invalidateAll}); nếu đang trong transaction thì xóa thêm lần nữa SAU commit (một lần nạp xen giữa không giữ dữ liệu
 * cũ). Chống đua "nạp chậm ghi đè sau khi xóa" bằng bộ đếm thế hệ: lần nạp bắt đầu trước một lần xóa thì kết quả bị
 * bỏ. TTL {@link #TTL_MS} chỉ là lưới an toàn khi ai đó sửa DB bằng tay.
 *
 * <p>Mỗi lần quyền thay đổi phát {@link RoomAccessChangedEvent} (sau commit) → {@code RoomAccessRevoker} chủ động dừng
 * Remote / lưới màn hình / buổi phát không còn được phép.
 */
@Service
public class RoomAccessService {

    private static final Logger log = LoggerFactory.getLogger(RoomAccessService.class);

    public static final String ROOM_FORBIDDEN = "ROOM_FORBIDDEN";
    public static final String ROOM_FORBIDDEN_MESSAGE = "Bạn không được phân công phòng máy này";
    /** v1.14 (ADR-018) – message của 403 FORBIDDEN khi ADMIN gọi thao tác giảng dạy ({@link #requireTeaching}). */
    public static final String TEACHING_FORBIDDEN_MESSAGE =
            "Quản trị viên chỉ giám sát – thao tác giảng dạy do giảng viên thực hiện";
    static final long TTL_MS = 60_000;
    static final long DENIED_AUDIT_INTERVAL_MS = 60_000;

    /** exists=false → user đã bị xóa. rooms bất biến. */
    public record Access(boolean exists, boolean admin, Set<Integer> rooms, long loadedAt) {
        static final Access NONE = new Access(false, false, Set.of(), 0);

        public boolean canAccess(Integer roomId) {
            if (!exists || roomId == null) return false;
            return admin || rooms.contains(roomId);
        }
    }

    /** Sự kiện "quyền theo phòng đã đổi". userId = null → có thể ảnh hưởng mọi user (xóa phòng, chuyển máy). */
    public record RoomAccessChangedEvent(Integer userId, String reason) {}

    private final UserRepository users;
    private final RoomAssignmentRepository assignments;
    private final ComputerRepository computers;
    private final ComputerRoomRepository rooms;
    private final ExamRepository exams;
    private final AuditService audit;
    private final ApplicationEventPublisher events;
    private final LongSupplier clock;

    private vn.edu.vku.labmaster.repository.WorkspaceRepository workspaces;

    /** v1.10 (setter – giữ nguyên constructor cho test): phân quyền theo phòng của bài tập thực hành. */
    @org.springframework.beans.factory.annotation.Autowired(required = false)
    public void setWorkspaces(vn.edu.vku.labmaster.repository.WorkspaceRepository workspaces) {
        this.workspaces = workspaces;
    }

    private final ConcurrentHashMap<Integer, Access> cache = new ConcurrentHashMap<>();
    private final AtomicLong generation = new AtomicLong();
    private final ConcurrentHashMap<Integer, Long> lastDeniedAudit = new ConcurrentHashMap<>();

    @org.springframework.beans.factory.annotation.Autowired
    public RoomAccessService(UserRepository users, RoomAssignmentRepository assignments, ComputerRepository computers,
                             ComputerRoomRepository rooms, ExamRepository exams, AuditService audit,
                             ApplicationEventPublisher events) {
        this(users, assignments, computers, rooms, exams, audit, events, System::currentTimeMillis);
    }

    RoomAccessService(UserRepository users, RoomAssignmentRepository assignments, ComputerRepository computers,
                      ComputerRoomRepository rooms, ExamRepository exams, AuditService audit,
                      ApplicationEventPublisher events, LongSupplier clock) {
        this.users = users;
        this.assignments = assignments;
        this.computers = computers;
        this.rooms = rooms;
        this.exams = exams;
        this.audit = audit;
        this.events = events;
        this.clock = clock;
    }

    // ------------------------------------------------------------------ tra cứu

    /** Quyền hiện tại của user (từ cache, nạp từ DB khi thiếu/hết hạn). userId null → NONE. */
    public Access access(Integer userId) {
        if (userId == null) return Access.NONE;
        Access a = cache.get(userId);
        if (a != null && clock.getAsLong() - a.loadedAt() < TTL_MS) return a;
        long gen = generation.get();
        Access loaded = load(userId);
        cache.put(userId, loaded);
        // Có lần invalidate xen giữa lúc nạp → kết quả có thể là dữ liệu cũ → bỏ (lần sau nạp lại)
        if (generation.get() != gen) cache.remove(userId, loaded);
        return loaded;
    }

    private Access load(Integer userId) {
        return users.findById(userId).map(u -> {
            boolean admin = u.getRole() == Role.ROLE_ADMIN;
            Set<Integer> r = admin ? Set.of() : Set.copyOf(assignments.findRoomIdsByUserId(userId));
            return new Access(true, admin, r, clock.getAsLong());
        }).orElseGet(() -> new Access(false, false, Set.of(), clock.getAsLong()));
    }

    public boolean exists(Integer userId) {
        return access(userId).exists();
    }

    public boolean isAdmin(Integer userId) {
        Access a = access(userId);
        return a.exists() && a.admin();
    }

    public boolean canAccessRoom(Integer userId, Integer roomId) {
        return access(userId).canAccess(roomId);
    }

    public boolean canAccessRoom(AuthUser user, Integer roomId) {
        return user != null && canAccessRoom(user.id(), roomId);
    }

    /** Phòng HIỆN TẠI của máy (đọc DB). Máy không tồn tại → false. */
    public boolean canAccessComputer(Integer userId, Integer computerId) {
        if (computerId == null) return false;
        Access a = access(userId);
        if (!a.exists()) return false;
        return computers.findById(computerId).map(c -> a.canAccess(c.getRoomId())).orElse(false);
    }

    /** Phòng của ca thi. Ca thi không tồn tại → false. */
    public boolean canAccessExam(Integer userId, Integer examId) {
        if (examId == null) return false;
        Access a = access(userId);
        if (!a.exists()) return false;
        return exams.findById(examId).map(e -> a.canAccess(e.getRoomId())).orElse(false);
    }

    /** v1.10 – phòng của bài tập thực hành. Bài tập không tồn tại → false. */
    public boolean canAccessWorkspace(Integer userId, Integer workspaceId) {
        if (workspaceId == null || workspaces == null) return false;
        Access a = access(userId);
        if (!a.exists()) return false;
        return workspaces.findById(workspaceId).map(w -> a.canAccess(w.getRoomId())).orElse(false);
    }

    /** null = mọi phòng (ADMIN); ngược lại tập phòng được phân công (có thể rỗng; user không tồn tại → rỗng). */
    public Set<Integer> accessibleRoomIds(AuthUser user) {
        Access a = access(user == null ? null : user.id());
        if (!a.exists()) return Set.of();
        return a.admin() ? null : a.rooms();
    }

    /** Danh sách phòng cho /auth/me: admin → mọi phòng hiện có; teacher → phòng được gán (đã sắp xếp). */
    public List<Integer> visibleRoomIds(AuthUser user) {
        Set<Integer> allowed = accessibleRoomIds(user);
        List<Integer> all = rooms.findAll().stream().map(r -> r.getId()).sorted().toList();
        if (allowed == null) return all;
        return all.stream().filter(allowed::contains).toList();
    }

    // ------------------------------------------------------------------ TEACHING (v1.14, ADR-018)

    /**
     * Thao tác giảng dạy (ký hiệu {@code TEACHING}, docs/03 Mục 0): chỉ ROLE_TEACHER. ROLE_ADMIN → 403 {@code FORBIDDEN}
     * ({@link #TEACHING_FORBIDDEN_MESSAGE}) – quản trị viên vẫn ĐỌC được mọi dữ liệu đào tạo (giám sát) nhưng không điều
     * hành giảng dạy. Gọi ĐẦU TIÊN trong controller, trước kiểm phòng và mọi tác dụng phụ. Role trong {@link AuthUser}
     * do {@code JwtAuthFilter} đọc lại từ DB mỗi request (không tin claim JWT). user null → bỏ qua (Security đã chặn 401).
     */
    public static void requireTeaching(AuthUser user) {
        if (user != null && user.isAdmin()) throw ApiException.forbidden(TEACHING_FORBIDDEN_MESSAGE);
    }

    // ------------------------------------------------------------------ REST (404 → 403 ROOM_FORBIDDEN)

    /** Phòng không tồn tại → 404; không được phân công → 403 ROOM_FORBIDDEN. */
    public void requireRoom(AuthUser user, Integer roomId) {
        if (roomId == null || !rooms.existsById(roomId)) throw ApiException.notFound("Phòng máy " + roomId + " không tồn tại");
        checkRoom(user, roomId);
    }

    /** POST /exams: phòng không tồn tại → để ExamService trả 400 như cũ; tồn tại mà không được phân công → 403. */
    public void checkRoomIfExists(AuthUser user, Integer roomId) {
        if (roomId != null && rooms.existsById(roomId)) checkRoom(user, roomId);
    }

    /** Chỉ kiểm phân công (phòng đã biết là tồn tại) → 403 ROOM_FORBIDDEN. */
    public void checkRoom(AuthUser user, Integer roomId) {
        if (!canAccessRoom(user, roomId)) throw forbidden(user, "roomId=" + roomId);
    }

    /** Máy không tồn tại → 404; phòng HIỆN TẠI của máy không được phân công → 403. */
    public Computer requireComputer(AuthUser user, Integer computerId) {
        Computer c = computerId == null ? null : computers.findById(computerId).orElse(null);
        if (c == null) throw ApiException.notFound("Không tìm thấy máy #" + computerId);
        if (!canAccessRoom(user, c.getRoomId())) throw forbidden(user, "computerId=" + computerId + ", roomId=" + c.getRoomId());
        return c;
    }

    /** Lệnh nhiều máy: MỘT máy không được phép → 403 cho cả yêu cầu (gọi trước mọi tác dụng phụ). */
    public void requireComputers(AuthUser user, Collection<Computer> targets) {
        Access a = access(user == null ? null : user.id());
        List<Integer> denied = targets.stream().filter(c -> !a.canAccess(c.getRoomId()))
                .map(Computer::getId).sorted().toList();
        if (!denied.isEmpty()) throw forbidden(user, "commands targets=" + denied);
    }

    /** Ca thi không tồn tại → 404; phòng của ca thi không được phân công → 403. */
    public Exam requireExam(AuthUser user, Integer examId) {
        Exam e = examId == null ? null : exams.findById(examId).orElse(null);
        if (e == null) throw ApiException.notFound("Không tìm thấy " + vn.edu.vku.labmaster.service.Terms.current().exam() + " #" + examId);
        if (!canAccessRoom(user, e.getRoomId())) throw forbidden(user, "examId=" + examId + ", roomId=" + e.getRoomId());
        return e;
    }

    /** v1.10 – bài tập không tồn tại → 404; phòng của bài tập không được phân công → 403. */
    public vn.edu.vku.labmaster.entity.Workspace requireWorkspace(AuthUser user, Integer workspaceId) {
        vn.edu.vku.labmaster.entity.Workspace w = workspaceId == null || workspaces == null ? null
                : workspaces.findById(workspaceId).orElse(null);
        if (w == null) throw ApiException.notFound("Không tìm thấy bài tập #" + workspaceId);
        if (!canAccessRoom(user, w.getRoomId())) throw forbidden(user, "workspaceId=" + workspaceId + ", roomId=" + w.getRoomId());
        return w;
    }

    /**
     * 403 ROOM_FORBIDDEN + log WARN mỗi lần + audit ROOM_ACCESS_DENIED tối đa 1 dòng / user / phút (không spam DB).
     */
    public ApiException forbidden(AuthUser user, String detail) {
        Integer uid = user == null ? null : user.id();
        log.warn("ROOM_FORBIDDEN: user={} ({}) → {}", uid, user == null ? "?" : user.username(), detail);
        if (uid != null) {
            long now = clock.getAsLong();
            boolean[] write = {false};
            lastDeniedAudit.compute(uid, (k, last) -> {
                if (last == null || now - last >= DENIED_AUDIT_INTERVAL_MS) {
                    write[0] = true;
                    return now;
                }
                return last;
            });
            if (write[0]) audit.log(uid, null, "ROOM_ACCESS_DENIED", truncate(detail, 500));
        }
        return new ApiException(HttpStatus.FORBIDDEN, ROOM_FORBIDDEN, ROOM_FORBIDDEN_MESSAGE);
    }

    // ------------------------------------------------------------------ thu hồi

    /** Đổi phân công / role / xóa user. */
    public void invalidate(Integer userId, String reason) {
        evict(userId);
        afterCommit(() -> {
            evict(userId);
            events.publishEvent(new RoomAccessChangedEvent(userId, reason));
        });
    }

    /** Xóa phòng (hoặc thay đổi ảnh hưởng nhiều user). */
    public void invalidateAll(String reason) {
        evictAll();
        afterCommit(() -> {
            evictAll();
            events.publishEvent(new RoomAccessChangedEvent(null, reason));
        });
    }

    /** Máy đổi phòng: cache theo user không đổi, nhưng phiên Remote đang mở có thể không còn được phép. */
    public void computerMoved(Integer computerId) {
        afterCommit(() -> events.publishEvent(new RoomAccessChangedEvent(null, "MOVE_COMPUTER #" + computerId)));
    }

    private void evict(Integer userId) {
        generation.incrementAndGet();
        if (userId != null) cache.remove(userId);
    }

    private void evictAll() {
        generation.incrementAndGet();
        cache.clear();
    }

    private static void afterCommit(Runnable r) {
        if (TransactionSynchronizationManager.isSynchronizationActive()) {
            TransactionSynchronizationManager.registerSynchronization(new TransactionSynchronization() {
                @Override
                public void afterCommit() {
                    r.run();
                }
            });
        } else {
            r.run();
        }
    }

    // ------------------------------------------------------------------ tiện ích

    /** roomId → danh sách username giáo viên phụ trách (cho RoomDto của ADMIN). */
    public Map<Integer, List<String>> teacherUsernamesByRoom() {
        return assignments.findTeacherUsernamesByRoom().stream().collect(Collectors.groupingBy(
                r -> (Integer) r[0], TreeMap::new, Collectors.mapping(r -> (String) r[1], Collectors.toList())));
    }

    /** userId → danh sách phòng được gán (cho UserDto của ADMIN). */
    public Map<Integer, List<Integer>> roomIdsByUser() {
        return assignments.findAllPairs().stream().collect(Collectors.groupingBy(
                r -> (Integer) r[0], Collectors.mapping(r -> (Integer) r[1], Collectors.toList())));
    }

    int cachedUsers() {
        return cache.size();
    }

    private static String truncate(String s, int n) {
        return s == null || s.length() <= n ? s : s.substring(0, n);
    }
}
