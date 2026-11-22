package vn.edu.vku.labmaster.service;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.test.util.ReflectionTestUtils;
import vn.edu.vku.labmaster.dto.ApiException;
import vn.edu.vku.labmaster.dto.SessionDtos.AttendanceEditRequest;
import vn.edu.vku.labmaster.dto.SessionDtos.AttendanceRow;
import vn.edu.vku.labmaster.dto.SessionDtos.Report;
import vn.edu.vku.labmaster.entity.*;
import vn.edu.vku.labmaster.repository.*;
import vn.edu.vku.labmaster.tcp.SessionRegistry;
import vn.edu.vku.labmaster.websocket.ComputerStatusPublisher;

import java.time.LocalDateTime;
import java.util.*;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

/** v1.7 – sửa tay điểm danh ("Vắng có phép"): lưu Server, báo cáo + con số tổng theo trạng thái cuối; dải IP phòng. */
class AttendanceOverrideTest {

    static final LocalDateTime T0 = LocalDateTime.of(2026, 11, 20, 8, 0);

    ClassSessionRepository sessions = mock(ClassSessionRepository.class);
    AttendanceRecordRepository records = mock(AttendanceRecordRepository.class);
    ComputerRepository computers = mock(ComputerRepository.class);
    UserRepository users = mock(UserRepository.class);
    AuditService audit = mock(AuditService.class);
    AttendanceOverrideRepository overrides = mock(AttendanceOverrideRepository.class);
    ClassSessionService svc = new ClassSessionService(sessions, records, computers, mock(ComputerRoomRepository.class), users,
            new SessionRegistry(), new RoomLocks(), mock(ComputerStatusPublisher.class), audit, mock(ResourceAlertRepository.class),
            mock(ExamViolationRepository.class), mock(ExamRepository.class), mock(AppBlockEventRepository.class),
            mock(AuditLogRepository.class), overrides);

    final List<AttendanceOverride> ovDb = new ArrayList<>();
    final List<AttendanceRecord> recDb = new ArrayList<>();
    ClassSession session = new ClassSession(1, "Thực hành", 2, T0);
    Computer pc1 = computer(1, "LAB01-PC01"), pc2 = computer(2, "LAB01-PC02"), pc3 = computer(3, "LAB01-PC03");

    static Computer computer(int id, String name) {
        Computer c = mock(Computer.class);
        when(c.getId()).thenReturn(id);
        when(c.getComputerName()).thenReturn(name);
        when(c.getRoomId()).thenReturn(1);
        return c;
    }

    @BeforeEach
    void setUp() {
        ReflectionTestUtils.setField(session, "id", 9);
        session.end(2, T0.plusHours(2));
        when(sessions.findById(9)).thenReturn(Optional.of(session));
        when(computers.findByRoomIdOrderByComputerNameAsc(1)).thenReturn(List.of(pc1, pc2, pc3));
        when(computers.findById(anyInt())).thenAnswer(i -> List.of(pc1, pc2, pc3).stream().filter(c -> c.getId().equals(i.getArgument(0))).findFirst());
        recDb.add(new AttendanceRecord(9, 1, "sv01", T0.plusMinutes(2)));               // PC01 đúng giờ
        recDb.add(new AttendanceRecord(9, 2, "sv02", T0.plusMinutes(30)));              // PC02 trễ
        recDb.forEach(r -> r.close(T0.plusHours(1)));                                    // PC03 vắng (không bản ghi)
        when(records.findBySessionIdOrderByComputerIdAscFirstSeenAsc(9)).thenReturn(recDb);
        when(records.countPresent(9)).thenReturn(2L);
        when(overrides.findBySessionId(9)).thenAnswer(i -> new ArrayList<>(ovDb));
        when(overrides.findBySessionIdAndComputerIdAndWindowsUser(eq(9), anyInt(), anyString())).thenAnswer(i -> ovDb.stream()
                .filter(o -> o.getComputerId().equals(i.getArgument(1)) && o.getWindowsUser().equals(i.getArgument(2))).findFirst());
        when(overrides.save(any())).thenAnswer(i -> {
            AttendanceOverride o = i.getArgument(0);
            if (!ovDb.contains(o)) ovDb.add(o);
            return o;
        });
        doAnswer(i -> ovDb.remove((AttendanceOverride) i.getArgument(0))).when(overrides).delete(any());
        User t = mock(User.class);
        when(t.getId()).thenReturn(2);
        when(t.getUsername()).thenReturn("teacher");
        when(users.findAllById(any())).thenReturn(List.of(t));
    }

    AttendanceRow row(Report r, int computerId) {
        return r.attendance().stream().filter(a -> a.computerId() == computerId).findFirst().orElseThrow();
    }

    @Test
    void reportWithoutOverrides_autoStatuses_andCounts() {
        Report r = svc.report(9);
        assertThat(row(r, 1).status()).isEqualTo("PRESENT");
        assertThat(row(r, 2).status()).isEqualTo("LATE");
        assertThat(row(r, 3).status()).isEqualTo("ABSENT");
        assertThat(row(r, 3).autoStatus()).isEqualTo("ABSENT");
        assertThat(row(r, 3).overridden()).isFalse();
        assertThat(r.summary().present()).isEqualTo(2);
        assertThat(r.summary().late()).isEqualTo(1);
        assertThat(r.summary().absent()).isEqualTo(1);
        assertThat(r.summary().excused()).isZero();
    }

    @Test
    void absentToExcused_savedOnServer_summaryFollows_auditLogged() {
        Report r = svc.editAttendance(9, new AttendanceEditRequest(3, null, "excused", "Xin nghỉ qua mail"), 2);
        AttendanceRow a = row(r, 3);
        assertThat(a.status()).isEqualTo("EXCUSED");
        assertThat(a.autoStatus()).isEqualTo("ABSENT");
        assertThat(a.overridden()).isTrue();
        assertThat(a.note()).isEqualTo("Xin nghỉ qua mail");
        assertThat(a.overriddenBy()).isEqualTo("teacher");
        assertThat(r.summary().absent()).isZero();
        assertThat(r.summary().excused()).isEqualTo(1);
        assertThat(r.summary().present()).isEqualTo(2);
        assertThat(ovDb).hasSize(1);
        verify(audit).log(eq(2), eq(3), eq("EDIT_ATTENDANCE"), contains("ABSENT -> EXCUSED"));
    }

    @Test
    void lateToPresent_and_presentToAbsent_changeCounts_andPresentCount() {
        svc.editAttendance(9, new AttendanceEditRequest(2, "sv02", "PRESENT", null), 2);
        Report r = svc.editAttendance(9, new AttendanceEditRequest(1, "sv01", "ABSENT", "Máy bật nhưng người không có mặt"), 2);
        assertThat(r.summary().late()).isZero();
        assertThat(r.summary().present()).isEqualTo(1);
        assertThat(r.summary().absent()).isEqualTo(2);
        assertThat(r.session().presentCount()).isEqualTo(1);
    }

    @Test
    void autoClearsOverride() {
        svc.editAttendance(9, new AttendanceEditRequest(3, "", "EXCUSED", null), 2);
        Report r = svc.editAttendance(9, new AttendanceEditRequest(3, "", "AUTO", null), 2);
        assertThat(row(r, 3).status()).isEqualTo("ABSENT");
        assertThat(row(r, 3).overridden()).isFalse();
        assertThat(ovDb).isEmpty();
    }

    @Test
    void editAgain_updatesSameRow() {
        svc.editAttendance(9, new AttendanceEditRequest(3, null, "EXCUSED", null), 2);
        svc.editAttendance(9, new AttendanceEditRequest(3, null, "LATE", null), 2);
        assertThat(ovDb).hasSize(1);
        assertThat(ovDb.get(0).getStatus()).isEqualTo("LATE");
    }

    @Test
    void rejectsUnknownRow_badStatus_longNote() {
        assertThatThrownBy(() -> svc.editAttendance(9, new AttendanceEditRequest(1, "khac", "EXCUSED", null), 2))
                .isInstanceOf(ApiException.class);                                     // tài khoản không có bản ghi
        assertThatThrownBy(() -> svc.editAttendance(9, new AttendanceEditRequest(1, "", "EXCUSED", null), 2))
                .isInstanceOf(ApiException.class);                                     // máy có mặt không có dòng "Vắng"
        assertThatThrownBy(() -> svc.editAttendance(9, new AttendanceEditRequest(99, null, "EXCUSED", null), 2))
                .isInstanceOf(ApiException.class);
        assertThatThrownBy(() -> svc.editAttendance(9, new AttendanceEditRequest(3, null, "SICK", null), 2))
                .isInstanceOf(ApiException.class);
        assertThatThrownBy(() -> svc.editAttendance(9, new AttendanceEditRequest(3, null, "EXCUSED", "x".repeat(201)), 2))
                .isInstanceOf(ApiException.class);
        assertThatThrownBy(() -> svc.editAttendance(9, new AttendanceEditRequest(null, null, "EXCUSED", null), 2))
                .isInstanceOf(ApiException.class);
        assertThat(ovDb).isEmpty();
    }

    @Test
    void countAttendance_perMachine() {
        AttendanceRow p = rowOf(1, "PRESENT"), l = rowOf(2, "LATE"), l2 = rowOf(2, "LATE"), e = rowOf(3, "EXCUSED"), a = rowOf(4, "ABSENT"),
                mixed1 = rowOf(5, "EXCUSED"), mixed2 = rowOf(5, "PRESENT");
        assertThat(ClassSessionService.countAttendance(List.of(p, l, l2, e, a, mixed1, mixed2))).containsExactly(3, 1, 1, 1);
    }

    static AttendanceRow rowOf(int id, String st) {
        return new AttendanceRow(id, "PC" + id, null, null, null, st, null, null, 0, false, st, false, null, null, null);
    }

    @Test
    void roomSubnetValidation() {
        assertThat(AdminService.validSubnet("192.168.1.0/24")).isTrue();
        assertThat(AdminService.validSubnet("10.0.0.0/8")).isTrue();
        assertThat(AdminService.validSubnet("172.16.5.10")).isTrue();
        assertThat(AdminService.validSubnet("999.1.1.0/24")).isFalse();
        assertThat(AdminService.validSubnet("192.168.1.256/24")).isFalse();
        assertThat(AdminService.validSubnet("192.168.1.0/33")).isFalse();
        assertThat(AdminService.validSubnet("192.168.01.0/24")).isFalse();
        assertThat(AdminService.validSubnet("192.168.1/24")).isFalse();
    }
}
