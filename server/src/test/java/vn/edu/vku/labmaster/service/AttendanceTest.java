package vn.edu.vku.labmaster.service;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.test.util.ReflectionTestUtils;
import vn.edu.vku.labmaster.entity.AttendanceRecord;
import vn.edu.vku.labmaster.entity.ClassSession;
import vn.edu.vku.labmaster.entity.Computer;
import vn.edu.vku.labmaster.entity.ComputerRoom;
import vn.edu.vku.labmaster.repository.*;
import vn.edu.vku.labmaster.tcp.SessionRegistry;
import vn.edu.vku.labmaster.websocket.ComputerStatusPublisher;

import java.time.*;
import java.util.ArrayList;
import java.util.List;
import java.util.Objects;
import java.util.Optional;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

/** v1.6 F4 – cộng dồn thời gian online theo interval: kết nối / ngắt / đổi tài khoản Windows / kết thúc / khởi động lại. */
class AttendanceTest {

    static final LocalDateTime T0 = LocalDateTime.of(2026, 11, 20, 8, 0);

    // ------------------------------------------------------------------ entity thuần

    @Test
    void record_intervalMath() {
        AttendanceRecord r = new AttendanceRecord(1, 3, "sv01", T0);
        r.close(T0.plusMinutes(10));
        assertThat(r.getOnlineSeconds()).isEqualTo(600);
        assertThat(r.isOnline()).isFalse();
        r.close(T0.plusMinutes(15));                      // đóng lần 2: không cộng thêm
        assertThat(r.getOnlineSeconds()).isEqualTo(600);
        r.open(T0.plusMinutes(20));
        r.open(T0.plusMinutes(25));                       // mở lặp: giữ mốc mở đầu tiên
        assertThat(r.onlineSecondsAt(T0.plusMinutes(30))).isEqualTo(600 + 600);
        r.close(T0.plusMinutes(30));
        assertThat(r.getOnlineSeconds()).isEqualTo(1200);
        assertThat(r.getFirstSeen()).isEqualTo(T0);
        assertThat(r.getLastSeen()).isEqualTo(T0.plusMinutes(30));
        r.open(T0.plusMinutes(40));
        r.close(T0.plusMinutes(35));                      // đồng hồ lùi → không âm
        assertThat(r.getOnlineSeconds()).isEqualTo(1200);
    }

    // ------------------------------------------------------------------ service với repo trong bộ nhớ

    ClassSessionRepository sessions = mock(ClassSessionRepository.class);
    AttendanceRecordRepository records = mock(AttendanceRecordRepository.class);
    ComputerRepository computers = mock(ComputerRepository.class);
    ComputerRoomRepository rooms = mock(ComputerRoomRepository.class);
    ComputerStatusPublisher publisher = mock(ComputerStatusPublisher.class);
    ClassSessionService svc = new ClassSessionService(sessions, records, computers, rooms, mock(UserRepository.class),
            new SessionRegistry(), new RoomLocks(), publisher, mock(AuditService.class), mock(ResourceAlertRepository.class),
            mock(ExamViolationRepository.class), mock(ExamRepository.class), mock(AppBlockEventRepository.class),
            mock(AuditLogRepository.class), mock(AttendanceOverrideRepository.class));

    final List<AttendanceRecord> db = new ArrayList<>();
    ClassSession session = new ClassSession(1, "Thực hành", 2, T0);
    LocalDateTime now = T0;

    @BeforeEach
    void setUp() {
        ReflectionTestUtils.setField(session, "id", 9);
        when(sessions.findFirstByRoomIdAndEndedAtIsNull(1)).thenAnswer(i -> session.isActive() ? Optional.of(session) : Optional.empty());
        when(sessions.findFirstByRoomIdAndEndedAtIsNull(2)).thenReturn(Optional.empty());
        when(sessions.findById(9)).thenReturn(Optional.of(session));
        when(sessions.markEnded(eq(9), any(), any())).thenAnswer(i -> {
            if (!session.isActive()) return 0;
            session.end(i.getArgument(1), i.getArgument(2));
            return 1;
        });
        when(rooms.findById(anyInt())).thenReturn(Optional.of(new ComputerRoom()));
        when(records.findOpenByComputer(anyInt())).thenAnswer(i -> db.stream()
                .filter(r -> r.getComputerId().equals(i.getArgument(0)) && r.isOnline()).toList());
        when(records.findOpenBySession(anyInt())).thenAnswer(i -> db.stream()
                .filter(r -> r.getSessionId().equals(i.getArgument(0)) && r.isOnline()).toList());
        when(records.findAllOpen()).thenAnswer(i -> db.stream().filter(AttendanceRecord::isOnline).toList());
        when(records.findBySessionIdAndComputerIdAndWindowsUser(anyInt(), anyInt(), anyString())).thenAnswer(i -> db.stream()
                .filter(r -> r.getSessionId().equals(i.getArgument(0)) && r.getComputerId().equals(i.getArgument(1))
                        && r.getWindowsUser().equals(i.getArgument(2))).findFirst());
        when(records.save(any())).thenAnswer(i -> {
            AttendanceRecord r = i.getArgument(0);
            if (db.stream().noneMatch(x -> x == r)) db.add(r);
            return r;
        });
        svc.setClock(new Clock() {
            @Override public ZoneId getZone() { return ZoneId.systemDefault(); }
            @Override public Clock withZone(ZoneId zone) { return this; }
            @Override public Instant instant() { return now.atZone(ZoneId.systemDefault()).toInstant(); }
        });
    }

    private Computer pc(int id, int room, String user) {
        Computer c = new Computer();
        ReflectionTestUtils.setField(c, "id", id);
        c.setRoomId(room);
        c.setComputerName("PC" + id);
        c.setWindowsUser(user);
        return c;
    }

    private AttendanceRecord rec(int computerId, String user) {
        return db.stream().filter(r -> r.getComputerId() == computerId && Objects.equals(r.getWindowsUser(), user)).findFirst().orElseThrow();
    }

    @Test
    void connectDisconnectReconnect_sameRecordAccumulates() {
        svc.onComputerOnline(pc(3, 1, "sv01"));
        now = T0.plusMinutes(10);
        svc.onComputerOffline(3);
        now = T0.plusMinutes(20);
        svc.onComputerOnline(pc(3, 1, "sv01"));
        assertThat(db).hasSize(1);
        now = T0.plusMinutes(25);
        svc.onComputerOffline(3);
        assertThat(rec(3, "sv01").getOnlineSeconds()).isEqualTo(15 * 60);
        assertThat(rec(3, "sv01").getFirstSeen()).isEqualTo(T0);
        verify(publisher, atLeastOnce()).send(eq("/topic/rooms/1/session"), eq(1), any());
    }

    @Test
    void switchWindowsUser_closesOldRecord_opensNew() {
        svc.onComputerOnline(pc(3, 1, "sv01"));
        now = T0.plusMinutes(30);
        // Agent nối lại với tài khoản khác (phiên cũ bị thay thế nên không qua đường ngắt kết nối)
        svc.onComputerOnline(pc(3, 1, "sv02"));
        assertThat(rec(3, "sv01").getOnlineSeconds()).isEqualTo(30 * 60);
        assertThat(rec(3, "sv01").isOnline()).isFalse();
        assertThat(rec(3, "sv02").isOnline()).isTrue();
        assertThat(rec(3, "sv02").getFirstSeen()).isEqualTo(T0.plusMinutes(30));
    }

    @Test
    void nullWindowsUser_storedAsEmpty() {
        svc.onComputerOnline(pc(4, 1, null));
        assertThat(rec(4, "").isOnline()).isTrue();
    }

    @Test
    void moveToRoomWithoutSession_closesInterval() {
        svc.onComputerOnline(pc(3, 1, "sv01"));
        now = T0.plusMinutes(12);
        svc.onComputerOnline(pc(3, 2, "sv01")); // đổi phòng → restore ở phòng 2 (không có buổi)
        assertThat(db).hasSize(1);
        assertThat(rec(3, "sv01").getOnlineSeconds()).isEqualTo(12 * 60);
        assertThat(rec(3, "sv01").isOnline()).isFalse();
    }

    @Test
    void endSession_closesAllOpen_thenNoNewRecords() {
        svc.onComputerOnline(pc(3, 1, "sv01"));
        now = T0.plusMinutes(5);
        svc.onComputerOnline(pc(4, 1, "sv02"));
        now = T0.plusMinutes(45);
        svc.end(9, 2, null);
        assertThat(rec(3, "sv01").getOnlineSeconds()).isEqualTo(45 * 60);
        assertThat(rec(4, "sv02").getOnlineSeconds()).isEqualTo(40 * 60);
        assertThat(db).noneMatch(AttendanceRecord::isOnline);
        now = T0.plusMinutes(50);
        svc.onComputerOnline(pc(5, 1, "sv03"));
        assertThat(db).hasSize(2);
    }

    @Test
    void serverRestart_closesOpenIntervalsAtLastSeen() {
        svc.onComputerOnline(pc(3, 1, "sv01"));
        // heartbeat cuối cùng trước khi Server tắt: last_seen = T0+7
        ReflectionTestUtils.setField(rec(3, "sv01"), "lastSeen", T0.plusMinutes(7));
        now = T0.plusHours(2);
        svc.recoverAfterRestart();
        assertThat(rec(3, "sv01").getOnlineSeconds()).isEqualTo(7 * 60);
        assertThat(rec(3, "sv01").isOnline()).isFalse();
    }

    @Test
    void autoEnd_after12Hours_endsAtLimit() {
        svc.onComputerOnline(pc(3, 1, "sv01"));
        now = T0.plusHours(13);
        when(sessions.findByEndedAtIsNull()).thenReturn(List.of(session));
        svc.autoEndStale();
        assertThat(session.getEndedAt()).isEqualTo(T0.plusHours(12));
        assertThat(rec(3, "sv01").getOnlineSeconds()).isEqualTo(12 * 3600);
    }
}
