package vn.edu.vku.labmaster.security;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.context.ApplicationEventPublisher;
import vn.edu.vku.labmaster.dto.ApiException;
import vn.edu.vku.labmaster.entity.Computer;
import vn.edu.vku.labmaster.entity.Role;
import vn.edu.vku.labmaster.entity.User;
import vn.edu.vku.labmaster.repository.*;
import vn.edu.vku.labmaster.security.RoomAccessService.RoomAccessChangedEvent;
import vn.edu.vku.labmaster.service.AuditService;

import java.lang.reflect.Field;
import java.util.List;
import java.util.Optional;
import java.util.concurrent.atomic.AtomicLong;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

/** v1.5 – RoomAccessService: quy tắc, cache + xóa cache ngay, chống đua nạp/xóa, 403 ROOM_FORBIDDEN, audit giới hạn. */
class RoomAccessServiceTest {

    UserRepository users = mock(UserRepository.class);
    RoomAssignmentRepository assignments = mock(RoomAssignmentRepository.class);
    ComputerRepository computers = mock(ComputerRepository.class);
    ComputerRoomRepository rooms = mock(ComputerRoomRepository.class);
    ExamRepository exams = mock(ExamRepository.class);
    AuditService audit = mock(AuditService.class);
    ApplicationEventPublisher events = mock(ApplicationEventPublisher.class);
    AtomicLong now = new AtomicLong(1_000_000);
    RoomAccessService svc = new RoomAccessService(users, assignments, computers, rooms, exams, audit, events, now::get);

    AuthUser admin = new AuthUser(1, "admin", "ROLE_ADMIN");
    AuthUser teacherA = new AuthUser(2, "a", "ROLE_TEACHER");
    AuthUser teacherB = new AuthUser(3, "b", "ROLE_TEACHER");

    @BeforeEach
    void setUp() {
        when(users.findById(1)).thenReturn(Optional.of(user(1, Role.ROLE_ADMIN)));
        when(users.findById(2)).thenReturn(Optional.of(user(2, Role.ROLE_TEACHER)));
        when(users.findById(3)).thenReturn(Optional.of(user(3, Role.ROLE_TEACHER)));
        when(assignments.findRoomIdsByUserId(2)).thenReturn(List.of(1));
        when(assignments.findRoomIdsByUserId(3)).thenReturn(List.of(2));
        when(rooms.existsById(anyInt())).thenReturn(true);
        when(rooms.existsById(99)).thenReturn(false);
        when(computers.findById(10)).thenReturn(Optional.of(computer(10, 1)));
        when(computers.findById(20)).thenReturn(Optional.of(computer(20, 2)));
    }

    @Test
    void rules_adminAll_teacherAssignedOnly_unknownUserNothing() {
        assertThat(svc.canAccessRoom(1, 1)).isTrue();
        assertThat(svc.canAccessRoom(1, 2)).isTrue();
        assertThat(svc.accessibleRoomIds(admin)).isNull();
        assertThat(svc.canAccessRoom(2, 1)).isTrue();
        assertThat(svc.canAccessRoom(2, 2)).isFalse();
        assertThat(svc.accessibleRoomIds(teacherA)).containsExactly(1);
        assertThat(svc.canAccessRoom(77, 1)).isFalse(); // user không tồn tại
        assertThat(svc.canAccessRoom((Integer) null, 1)).isFalse();
        assertThat(svc.canAccessRoom(2, null)).isFalse();
        assertThat(svc.canAccessComputer(2, 10)).isTrue();
        assertThat(svc.canAccessComputer(2, 20)).isFalse();
        assertThat(svc.canAccessComputer(2, 404)).isFalse();
    }

    @Test
    void adminRow_inAssignments_hasNoEffect_andRoleReadFromDb_notToken() {
        // Token nói ADMIN nhưng DB nói TEACHER (đã bị hạ quyền) → theo DB
        AuthUser staleToken = new AuthUser(2, "a", "ROLE_ADMIN");
        assertThat(svc.accessibleRoomIds(staleToken)).containsExactly(1);
        assertThat(svc.canAccessRoom(staleToken, 2)).isFalse();
    }

    @Test
    void cache_hitsDbOnce_untilInvalidated() {
        for (int i = 0; i < 100; i++) svc.canAccessRoom(2, 1);
        verify(assignments, times(1)).findRoomIdsByUserId(2);

        when(assignments.findRoomIdsByUserId(2)).thenReturn(List.of()); // admin gỡ phân công
        assertThat(svc.canAccessRoom(2, 1)).isTrue(); // còn trong cache
        svc.invalidate(2, "test");
        assertThat(svc.canAccessRoom(2, 1)).isFalse(); // NGAY sau khi xóa cache
        verify(events).publishEvent(any(RoomAccessChangedEvent.class));
    }

    @Test
    void invalidate_userDeleted_roleChanged_roomDeleted() {
        assertThat(svc.canAccessRoom(3, 2)).isTrue();
        when(users.findById(3)).thenReturn(Optional.empty());
        svc.invalidate(3, "DELETE_USER");
        assertThat(svc.exists(3)).isFalse();
        assertThat(svc.canAccessRoom(3, 2)).isFalse();

        assertThat(svc.isAdmin(1)).isTrue();
        when(users.findById(1)).thenReturn(Optional.of(user(1, Role.ROLE_TEACHER)));
        when(assignments.findRoomIdsByUserId(1)).thenReturn(List.of());
        svc.invalidate(1, "UPDATE_USER");
        assertThat(svc.canAccessRoom(1, 1)).isFalse(); // ADMIN → TEACHER chỉ còn phòng đang gán (rỗng)

        assertThat(svc.canAccessRoom(2, 1)).isTrue();
        when(assignments.findRoomIdsByUserId(2)).thenReturn(List.of());
        svc.invalidateAll("DELETE_ROOM");
        assertThat(svc.cachedUsers()).isZero();
        assertThat(svc.canAccessRoom(2, 1)).isFalse();
    }

    @Test
    void ttl_isSafetyNet_forManualDbEdits() {
        assertThat(svc.canAccessRoom(2, 1)).isTrue();
        when(assignments.findRoomIdsByUserId(2)).thenReturn(List.of());
        now.addAndGet(RoomAccessService.TTL_MS + 1);
        assertThat(svc.canAccessRoom(2, 1)).isFalse();
    }

    @Test
    void loadRacingWithInvalidate_staleResultIsDiscarded() {
        // Lần nạp đọc DB CŨ, trong lúc đó admin đổi phân công + invalidate → kết quả cũ không được ở lại cache
        when(assignments.findRoomIdsByUserId(2)).thenAnswer(inv -> {
            svc.invalidate(2, "concurrent");
            return List.of(1);
        });
        svc.access(2);
        when(assignments.findRoomIdsByUserId(2)).thenReturn(List.of());
        assertThat(svc.canAccessRoom(2, 1)).isFalse();
    }

    @Test
    void require_404_then_403_roomForbidden_withVietnameseMessage() {
        assertThatThrownBy(() -> svc.requireRoom(teacherA, 99))
                .isInstanceOfSatisfying(ApiException.class, e -> assertThat(e.status().value()).isEqualTo(404));
        assertThatThrownBy(() -> svc.requireRoom(teacherA, 2))
                .isInstanceOfSatisfying(ApiException.class, e -> {
                    assertThat(e.status().value()).isEqualTo(403);
                    assertThat(e.error()).isEqualTo("ROOM_FORBIDDEN");
                    assertThat(e.getMessage()).isEqualTo("Bạn không được phân công phòng máy này");
                });
        assertThatThrownBy(() -> svc.requireComputer(teacherA, 404))
                .isInstanceOfSatisfying(ApiException.class, e -> assertThat(e.status().value()).isEqualTo(404));
        assertThat(svc.requireComputer(teacherA, 10).getId()).isEqualTo(10);
        assertThatThrownBy(() -> svc.requireComputer(teacherA, 20))
                .isInstanceOfSatisfying(ApiException.class, e -> assertThat(e.error()).isEqualTo("ROOM_FORBIDDEN"));
        svc.requireRoom(admin, 2); // admin luôn được
    }

    @Test
    void requireComputers_oneForbidden_rejectsWholeRequest() {
        svc.requireComputers(teacherA, List.of(computer(10, 1), computer(11, 1)));
        assertThatThrownBy(() -> svc.requireComputers(teacherA, List.of(computer(10, 1), computer(20, 2))))
                .isInstanceOfSatisfying(ApiException.class, e -> assertThat(e.error()).isEqualTo("ROOM_FORBIDDEN"));
        svc.requireComputers(admin, List.of(computer(10, 1), computer(20, 2)));
    }

    @Test
    void roomAccessDenied_auditedAtMostOncePerUserPerMinute() {
        for (int i = 0; i < 5; i++) {
            assertThatThrownBy(() -> svc.requireRoom(teacherA, 2)).isInstanceOf(ApiException.class);
        }
        verify(audit, times(1)).log(eq(2), isNull(), eq("ROOM_ACCESS_DENIED"), anyString());
        assertThatThrownBy(() -> svc.requireRoom(teacherB, 1)).isInstanceOf(ApiException.class); // user khác: ghi riêng
        verify(audit, times(1)).log(eq(3), isNull(), eq("ROOM_ACCESS_DENIED"), anyString());
        now.addAndGet(RoomAccessService.DENIED_AUDIT_INTERVAL_MS);
        assertThatThrownBy(() -> svc.requireRoom(teacherA, 2)).isInstanceOf(ApiException.class);
        verify(audit, times(2)).log(eq(2), isNull(), eq("ROOM_ACCESS_DENIED"), anyString());
    }

    static User user(int id, Role role) {
        User u = new User();
        u.setUsername("u" + id);
        u.setRole(role);
        setField(u, "id", id);
        return u;
    }

    static Computer computer(int id, int roomId) {
        Computer c = new Computer();
        c.setRoomId(roomId);
        setField(c, "id", id);
        return c;
    }

    static void setField(Object o, String name, Object v) {
        try {
            Field f = o.getClass().getDeclaredField(name);
            f.setAccessible(true);
            f.set(o, v);
        } catch (ReflectiveOperationException e) {
            throw new IllegalStateException(e);
        }
    }
}
