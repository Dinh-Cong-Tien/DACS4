package vn.edu.vku.labmaster.service;

import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Service;
import vn.edu.vku.labmaster.config.LabmasterProperties;
import vn.edu.vku.labmaster.dto.AdminDtos.*;
import vn.edu.vku.labmaster.dto.ApiException;
import vn.edu.vku.labmaster.entity.*;
import vn.edu.vku.labmaster.repository.*;
import vn.edu.vku.labmaster.security.AuthUser;
import vn.edu.vku.labmaster.tcp.ClientSession;
import vn.edu.vku.labmaster.tcp.Opcode;
import vn.edu.vku.labmaster.tcp.SessionRegistry;
import vn.edu.vku.labmaster.websocket.ComputerStatusPublisher;

import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.TreeSet;
import org.springframework.transaction.support.TransactionTemplate;
import vn.edu.vku.labmaster.security.RoomAccessService;
import java.util.Locale;
import java.util.regex.Pattern;

/** Quản trị tài khoản, phòng máy, máy trạm (NICE TO HAVE – docs/03 Mục 7). Chỉ ROLE_ADMIN. */
@Service
public class AdminService {

    private static final Pattern USERNAME = Pattern.compile("^[a-zA-Z0-9._-]{3,50}$");

    private final UserRepository users;
    private final ComputerRoomRepository rooms;
    private final ComputerRepository computers;
    private final ExamRepository exams;
    private final PasswordEncoder encoder;
    private final SessionRegistry registry;
    private final RoomLocks roomLocks;
    private final ComputerStatusPublisher publisher;
    private final AuditService audit;
    private final LabmasterProperties props;
    private final BroadcastService broadcast;
    private final StateRestorer restorer;
    private final ThumbnailService thumbnails;
    private final RoomAssignmentRepository assignments;
    private final RoomAccessService access;
    private final TransactionTemplate tx;
    private AppPolicyService appPolicies;
    private ParticipantService participants;
    private WorkspaceService workspaces;

    /** v1.10 (setter): máy rời phòng có bài tập đang chạy → WORKSPACE_END. */
    private HandService hands;

    /** v1.11 (setter): máy đổi phòng → hạ tay ở phòng cũ. */
    @org.springframework.beans.factory.annotation.Autowired
    public void setV111(HandService hands) {
        this.hands = hands;
    }

    @org.springframework.beans.factory.annotation.Autowired
    public void setWorkspaces(WorkspaceService workspaces) {
        this.workspaces = workspaces;
    }

    /** v1.8 (setter): máy chuyển phòng → người đang ở máy rời buổi của phòng cũ. */
    @org.springframework.beans.factory.annotation.Autowired
    public void setParticipants(ParticipantService participants) {
        this.participants = participants;
    }

    /**
     * v1.6 (setter): đổi phòng máy → gửi chính sách tập trung của phòng mới. Điểm danh (đóng interval phòng cũ, mở
     * interval phòng mới) và xóa chỗ ngồi (ComputerRepository.setRoom) đã nằm trong đường restore / setRoom.
     */
    @org.springframework.beans.factory.annotation.Autowired
    public void setAppPolicies(AppPolicyService appPolicies) {
        this.appPolicies = appPolicies;
    }

    private PasswordChangePolicy pwPolicy; // FT-01
    private vn.edu.vku.labmaster.repository.AuditLogRepository auditLogs; // v1.21: cột "Đăng nhập gần nhất"

    @org.springframework.beans.factory.annotation.Autowired(required = false)
    public void setAuditLogRepository(vn.edu.vku.labmaster.repository.AuditLogRepository r) { this.auditLogs = r; }

    @org.springframework.beans.factory.annotation.Autowired(required = false)
    public void setPasswordChangePolicy(PasswordChangePolicy p) { this.pwPolicy = p; }

    public AdminService(UserRepository users, ComputerRoomRepository rooms, ComputerRepository computers,
                        ExamRepository exams, PasswordEncoder encoder, SessionRegistry registry, RoomLocks roomLocks,
                        ComputerStatusPublisher publisher, AuditService audit, LabmasterProperties props,
                        BroadcastService broadcast, StateRestorer restorer, ThumbnailService thumbnails,
                        RoomAssignmentRepository assignments, RoomAccessService access, TransactionTemplate tx) {
        this.assignments = assignments;
        this.access = access;
        this.tx = tx;
        this.users = users;
        this.rooms = rooms;
        this.computers = computers;
        this.exams = exams;
        this.encoder = encoder;
        this.registry = registry;
        this.roomLocks = roomLocks;
        this.publisher = publisher;
        this.audit = audit;
        this.props = props;
        this.broadcast = broadcast;
        this.restorer = restorer;
        this.thumbnails = thumbnails;
    }

    // ------------------------------------------------------------------ users

    private PresenceService presence;

    private StaffScreenService staffScreens;

    /** v1.22: xóa tài khoản → bỏ ảnh màn hình đã lưu. */
    @org.springframework.beans.factory.annotation.Autowired(required = false)
    public void setStaffScreenService(StaffScreenService staffScreens) {
        this.staffScreens = staffScreens;
    }

    @org.springframework.beans.factory.annotation.Autowired(required = false)
    public void setPresenceService(PresenceService presence) {
        this.presence = presence;
    }

    public List<UserDto> users() {
        Map<Integer, List<Integer>> byUser = access.roomIdsByUser();
        Map<Integer, java.time.LocalDateTime> lastLogin = new java.util.HashMap<>();
        if (auditLogs != null) {
            for (Object[] r : auditLogs.lastLoginByUser()) {
                if (r[0] instanceof Number id && r[1] instanceof java.time.LocalDateTime at) lastLogin.put(id.intValue(), at);
            }
        }
        java.util.Set<Integer> pending = pwPolicy != null ? pwPolicy.pendingIds() : java.util.Set.of();
        return users.findAll().stream().sorted((a, b) -> a.getId().compareTo(b.getId()))
                .map(u -> {
                    UserDto d = toDto(u, byUser.getOrDefault(u.getId(), List.of()));
                    boolean must = pwPolicy != null && pwPolicy.required(u, pending);
                    return new UserDto(d.id(), d.username(), d.fullName(), d.role(), d.createdAt(), d.roomIds(), lastLogin.get(u.getId()), must,
                            presence == null ? null : presence.of(u.getId()));
                }).toList();
    }

    // ------------------------------------------------------------------ phân công phòng (v1.5)

    public UserRooms userRooms(Integer userId) {
        if (!users.existsById(userId)) throw ApiException.notFound("Không tìm thấy tài khoản #" + userId);
        return new UserRooms(userId, assignments.findRoomIdsByUserId(userId));
    }

    /**
     * Thay thế TOÀN BỘ phân công của user trong 1 transaction; phòng không tồn tại → 400; trùng lặp bỏ qua.
     * Sau commit: xóa cache quyền + thu hồi chủ động (Remote / lưới / buổi phát) – RoomAccessService.invalidate.
     */
    public UserRooms assignRooms(Integer userId, List<Integer> roomIds, AuthUser actor) {
        User u = users.findById(userId).orElseThrow(() -> ApiException.notFound("Không tìm thấy tài khoản #" + userId));
        if (roomIds == null) throw ApiException.badRequest("Cần roomIds (mảng, có thể rỗng)");
        if (roomIds.contains(null)) throw ApiException.badRequest("roomIds chứa giá trị null");
        List<Integer> wanted = new ArrayList<>(new TreeSet<>(roomIds));
        List<Integer> existing = rooms.findAllById(wanted).stream().map(ComputerRoom::getId).toList();
        if (existing.size() != wanted.size()) {
            List<Integer> missing = new ArrayList<>(wanted);
            missing.removeAll(existing);
            throw ApiException.badRequest("Phòng không tồn tại: " + missing);
        }
        tx.executeWithoutResult(status -> {
            assignments.deleteByUserId(userId);
            assignments.saveAll(wanted.stream().map(r -> new RoomAssignment(userId, r, actor.id())).toList());
        });
        access.invalidate(userId, "ASSIGN_ROOMS " + u.getUsername());
        audit.log(actor.id(), null, "ASSIGN_ROOMS", "user=" + u.getUsername() + " rooms=" + wanted.toString().replace(" ", ""));
        return new UserRooms(userId, wanted);
    }

    public UserDto createUser(UserRequest req, AuthUser actor) {
        if (req == null || req.username() == null || !USERNAME.matcher(req.username().trim()).matches()) {
            throw ApiException.badRequest("Tên đăng nhập 3–50 ký tự, chỉ gồm chữ, số, dấu . _ -");
        }
        String username = req.username().trim().toLowerCase(Locale.ROOT);
        if (users.findByUsername(username).isPresent()) {
            throw ApiException.conflict("INVALID_STATE", "Tên đăng nhập '" + username + "' đã tồn tại");
        }
        User u = new User();
        u.setUsername(username);
        u.setFullName(requireName(req.fullName()));
        u.setRole(parseRole(req.role()));
        u.setPasswordHash(encoder.encode(requirePassword(req.password())));
        try {
            u = users.saveAndFlush(u);
        } catch (DataIntegrityViolationException e) { // 2 request tạo cùng lúc → ràng buộc UNIQUE
            throw ApiException.conflict("INVALID_STATE", "Tên đăng nhập '" + username + "' đã tồn tại");
        }
        if (pwPolicy != null) pwPolicy.mark(u.getId(), actor.id()); // FT-01: mật khẩu do admin đặt → đổi ở lần đăng nhập đầu
        audit.log(actor.id(), null, "CREATE_USER", username + " (" + u.getRole() + ")");
        return toDto(u, List.of()); // tài khoản mới: chưa được phân công phòng nào (fail-closed)
    }

    public UserDto updateUser(Integer id, UserRequest req, AuthUser actor) {
        User u = users.findById(id).orElseThrow(() -> ApiException.notFound("Không tìm thấy tài khoản #" + id));
        if (req == null) throw ApiException.badRequest("Thiếu body");
        if (req.fullName() != null) u.setFullName(requireName(req.fullName()));
        if (req.role() != null) {
            Role r = parseRole(req.role());
            if (u.getId().equals(actor.id()) && r != Role.ROLE_ADMIN) {
                throw ApiException.conflict("INVALID_STATE", "Không thể tự hạ quyền của chính mình");
            }
            u.setRole(r);
        }
        boolean pwChanged = req.password() != null && !req.password().isEmpty();
        if (pwChanged) u.setPasswordHash(encoder.encode(requirePassword(req.password())));
        u = users.save(u);
        if (pwChanged && pwPolicy != null && !u.getId().equals(actor.id())) pwPolicy.mark(u.getId(), actor.id());
        // Đổi role (vd. ADMIN → TEACHER: chỉ còn các phòng đang được gán) → xóa cache + thu hồi ngay
        access.invalidate(u.getId(), "UPDATE_USER " + u.getUsername());
        audit.log(actor.id(), null, "UPDATE_USER", u.getUsername() + (pwChanged ? " (đặt lại mật khẩu)" : ""));
        return toDto(u, assignments.findRoomIdsByUserId(u.getId()));
    }

    public void deleteUser(Integer id, AuthUser actor) {
        User u = users.findById(id).orElseThrow(() -> ApiException.notFound("Không tìm thấy tài khoản #" + id));
        if (u.getId().equals(actor.id())) throw ApiException.conflict("INVALID_STATE", "Không thể xóa tài khoản đang đăng nhập");
        try {
            users.delete(u);
            users.flush();
        } catch (DataIntegrityViolationException e) {
            throw ApiException.conflict("INVALID_STATE",
                    "Tài khoản đã có dữ liệu (" + vn.edu.vku.labmaster.service.Terms.current().exam() + " / nhật ký) nên không xóa được – hãy đặt lại mật khẩu để vô hiệu hóa");
        }
        access.invalidate(id, "DELETE_USER " + u.getUsername()); // phiên STOMP đang mở mất mọi frame ngay
        if (staffScreens != null) staffScreens.forget(id); // v1.22
        audit.log(actor.id(), null, "DELETE_USER", u.getUsername());
    }

    // ------------------------------------------------------------------ rooms

    public RoomRow createRoom(RoomRequest req, AuthUser actor) {
        ComputerRoom r = new ComputerRoom();
        applyRoom(r, req);
        r = saveRoom(r);
        audit.log(actor.id(), null, "CREATE_ROOM", r.getRoomName());
        return new RoomRow(r.getId(), r.getRoomName(), r.getIpSubnet(), r.getDescription());
    }

    public RoomRow updateRoom(Integer id, RoomRequest req, AuthUser actor) {
        ComputerRoom r = rooms.findById(id).orElseThrow(() -> ApiException.notFound("Không tìm thấy phòng #" + id));
        applyRoom(r, req);
        r = saveRoom(r);
        audit.log(actor.id(), null, "UPDATE_ROOM", r.getRoomName());
        return new RoomRow(r.getId(), r.getRoomName(), r.getIpSubnet(), r.getDescription());
    }

    public void deleteRoom(Integer id, AuthUser actor) {
        ComputerRoom r = rooms.findById(id).orElseThrow(() -> ApiException.notFound("Không tìm thấy phòng #" + id));
        if (id == props.defaultRoomId()) {
            throw ApiException.conflict("INVALID_STATE", "Không xóa được phòng mặc định (máy mới tự đăng ký vào phòng này)");
        }
        if (computers.countByRoomId(id) > 0) {
            throw ApiException.conflict("INVALID_STATE", "Phòng còn máy trạm – hãy chuyển máy sang phòng khác trước");
        }
        if (!exams.findByRoomIdOrderByCreatedAtDesc(id).isEmpty()) {
            throw ApiException.conflict("INVALID_STATE", "Phòng đã có " + vn.edu.vku.labmaster.service.Terms.current().exam() + " (lưu kết quả) nên không xóa được");
        }
        rooms.delete(r); // room_assignments: ON DELETE CASCADE
        access.invalidateAll("DELETE_ROOM " + r.getRoomName());
        audit.log(actor.id(), null, "DELETE_ROOM", r.getRoomName());
    }

    // ------------------------------------------------------------------ computers

    /** Chuyển máy sang phòng khác. Máy đang thi → 409. Máy online: cập nhật luôn phòng của phiên TCP. */
    public void moveComputer(Integer computerId, Integer targetRoom, AuthUser actor) {
        Computer c = computers.findById(computerId).orElseThrow(() -> ApiException.notFound("Không tìm thấy máy #" + computerId));
        if (targetRoom == null || !rooms.existsById(targetRoom)) throw ApiException.badRequest("Phòng đích không tồn tại");
        if (targetRoom.equals(c.getRoomId())) return;
        Integer from = c.getRoomId();
        roomLocks.run(from, () -> {
            Computer cur = computers.findById(computerId).orElseThrow();
            if (cur.getStatus() == ComputerStatus.IN_EXAM) {
                throw ApiException.conflict("INVALID_STATE", "Máy " + cur.getComputerName() + " đang thi, không chuyển phòng được");
            }
            computers.setRoom(computerId, targetRoom);
            if (participants != null) participants.onComputerLeavingRoom(computerId, from);
            if (appPolicies != null) appPolicies.onComputerMoved(computerId, from); // v1.13: ngoại lệ ở phòng cũ bị xóa
            if (hands != null) hands.onComputerLeftRoom(computerId, actor == null ? null : actor.id()); // v1.11
            ClientSession s = registry.get(computerId);
            if (s != null) {
                s.bind(s.computerId(), s.mac(), targetRoom, s.computerName());
                // Phòng cũ đang phát bài giảng → máy rời phòng phải thôi xem (sendToRoom không còn nhắm tới nó).
                if (broadcast.isActiveForRoom(from)) s.send(Opcode.BROADCAST_STOP);
                // Lưới giám sát: phòng cũ có người xem mà phòng mới không → thôi gửi ảnh (phòng mới có → restore gửi START)
                if (thumbnails.isWatched(from) && !thumbnails.isWatched(targetRoom)) s.send(Opcode.STOP_THUMBNAILS);
                thumbnails.onComputerOffline(from); // v1.19: phòng cũ bớt 1 máy → có thể hạ bậc nhịp chụp
                // v1.10: phòng cũ có bài tập đang chạy → máy đóng đồng hồ (phòng mới có bài → restore gửi START)
                if (workspaces != null) workspaces.onComputerLeftRoom(s, from);
            }
            cur.setRoomId(targetRoom);
            // Dashboard: thẻ rời phòng cũ, vào phòng mới. v1.5: phát 2 lần với nhãn phòng cũ và mới để giáo viên
            // của TỪNG phòng đều nhận được (bộ lọc chiều ra lọc theo nhãn phòng).
            publisher.publishStatus(cur, cur.getStatus(), from);
            publisher.publishStatus(cur, cur.getStatus(), targetRoom);
        });
        // Máy online: áp trạng thái của phòng mới (ca thi đang chạy, bài giảng, khóa) như lúc kết nối lại.
        // Lấy lock phòng mới SAU khi đã nhả lock phòng cũ (không giữ 2 lock phòng cùng lúc – docs/05 Mục 5).
        ClientSession moved = registry.get(computerId);
        if (moved != null) roomLocks.run(targetRoom, () -> {
            restorer.restore(moved);
            // v1.6: phòng mới chưa từng cấu hình chế độ tập trung → gửi OFF (Agent bỏ chính sách của phòng cũ)
            if (appPolicies != null) appPolicies.sendOffIfUnconfigured(moved, targetRoom);
        });
        access.computerMoved(computerId); // phiên Remote của người không được phân công phòng mới → dừng
        audit.log(actor.id(), computerId, "MOVE_COMPUTER", "phòng " + from + " → " + targetRoom);
    }

    /** Xóa máy đã ngừng dùng (chỉ khi offline và chưa có bài nộp). */
    public void deleteComputer(Integer computerId, AuthUser actor) {
        Computer c = computers.findById(computerId).orElseThrow(() -> ApiException.notFound("Không tìm thấy máy #" + computerId));
        if (registry.isOnline(computerId)) {
            throw ApiException.conflict("INVALID_STATE", "Máy " + c.getComputerName() + " đang online – chỉ xóa được máy offline");
        }
        try {
            computers.delete(c);
            computers.flush();
        } catch (DataIntegrityViolationException e) {
            throw ApiException.conflict("INVALID_STATE", "Máy đã có bài thi / vi phạm được lưu nên không xóa được");
        }
        audit.log(actor.id(), null, "DELETE_COMPUTER", c.getComputerName() + " [" + c.getMacAddress() + "]");
    }

    // ------------------------------------------------------------------ helpers

    /** IPv4 "a.b.c.d" hoặc CIDR "a.b.c.d/n": mỗi số 0–255 (không số 0 đứng đầu thừa), n 0–32. */
    static boolean validSubnet(String s) {
        if (s == null || s.length() > 50 || !s.matches("^\\d{1,3}(\\.\\d{1,3}){3}(/\\d{1,2})?$")) return false;
        String[] ipAndPrefix = s.split("/");
        for (String part : ipAndPrefix[0].split("\\.")) {
            if (part.length() > 1 && part.startsWith("0")) return false;
            if (Integer.parseInt(part) > 255) return false;
        }
        return ipAndPrefix.length == 1 || Integer.parseInt(ipAndPrefix[1]) <= 32;
    }

    private void applyRoom(ComputerRoom r, RoomRequest req) {
        if (req == null || req.roomName() == null || req.roomName().isBlank()) throw ApiException.badRequest("Tên phòng không được trống");
        String name = req.roomName().trim();
        if (name.length() > 100) throw ApiException.badRequest("Tên phòng tối đa 100 ký tự");
        String subnet = req.ipSubnet() == null || req.ipSubnet().isBlank() ? null : req.ipSubnet().trim();
        if (subnet != null && !validSubnet(subnet)) {
            throw ApiException.badRequest("Dải IP không hợp lệ: mỗi số 0–255, phần sau dấu / từ 0–32 (vd. 192.168.1.0/24)");
        }
        r.setRoomName(name);
        r.setIpSubnet(subnet);
        r.setDescription(req.description() == null || req.description().isBlank() ? null : req.description().trim());
    }

    private ComputerRoom saveRoom(ComputerRoom r) {
        try {
            return rooms.saveAndFlush(r);
        } catch (DataIntegrityViolationException e) {
            throw ApiException.conflict("INVALID_STATE", "Tên phòng '" + r.getRoomName() + "' đã tồn tại");
        }
    }

    private static String requireName(String s) {
        if (s == null || s.isBlank()) throw ApiException.badRequest("Họ tên không được trống");
        if (s.trim().length() > 100) throw ApiException.badRequest("Họ tên tối đa 100 ký tự");
        return s.trim();
    }

    private static String requirePassword(String p) {
        String err = vn.edu.vku.labmaster.security.PasswordPolicy.violation(p);
        if (err != null) throw ApiException.badRequest(err);
        return p;
    }

    private static Role parseRole(String r) {
        try {
            return Role.valueOf(r == null ? "" : r.trim().toUpperCase(Locale.ROOT));
        } catch (IllegalArgumentException e) {
            throw ApiException.badRequest("role phải là ROLE_ADMIN hoặc ROLE_TEACHER");
        }
    }

    private static UserDto toDto(User u, List<Integer> roomIds) {
        return new UserDto(u.getId(), u.getUsername(), u.getFullName(), u.getRole().name(), u.getCreatedAt(), roomIds);
    }
}
