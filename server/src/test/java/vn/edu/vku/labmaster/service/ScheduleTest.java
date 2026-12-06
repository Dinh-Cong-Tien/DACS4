package vn.edu.vku.labmaster.service;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.springframework.test.util.ReflectionTestUtils;
import vn.edu.vku.labmaster.dto.ComputerDtos.CommandRequest;
import vn.edu.vku.labmaster.dto.ComputerDtos.CommandResult;
import vn.edu.vku.labmaster.entity.*;
import vn.edu.vku.labmaster.repository.*;
import vn.edu.vku.labmaster.security.AuthUser;
import vn.edu.vku.labmaster.security.RoomAccessService;
import vn.edu.vku.labmaster.service.ScheduleCalc.Decision;
import vn.edu.vku.labmaster.tcp.RecordingSession;
import vn.edu.vku.labmaster.tcp.SessionRegistry;
import vn.edu.vku.labmaster.websocket.ComputerStatusPublisher;

import java.time.*;
import java.util.List;
import java.util.Optional;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

/** v1.6 F3 – tính mốc chạy / bỏ lỡ (hàm thuần) + kiểm lại quyền của người tạo tại lúc chạy. */
class ScheduleTest {

    static final int MON_FRI = 1 | 2 | 4 | 8 | 16;
    static final LocalTime T0700 = LocalTime.of(7, 0);
    // 2026-11-16 là Thứ Hai
    static final LocalDate MON = LocalDate.of(2026, 11, 16);

    // ------------------------------------------------------------------ ScheduleCalc

    @Test
    void mask_roundTrip() {
        assertThat(ScheduleCalc.toMask(List.of(1, 2, 3, 4, 5))).isEqualTo(MON_FRI);
        assertThat(ScheduleCalc.toMask(List.of(7))).isEqualTo(64);
        assertThat(ScheduleCalc.fromMask(MON_FRI | 64)).containsExactly(1, 2, 3, 4, 5, 7);
        assertThat(ScheduleCalc.bit(MON.getDayOfWeek())).isEqualTo(1);
    }

    @Test
    void weekly_dueWithinGrace_runs_onceOnly() {
        LocalDateTime now = MON.atTime(7, 0, 20);
        LocalDateTime created = MON.minusDays(3).atTime(9, 0);
        var d = ScheduleCalc.decide(MON_FRI, null, T0700, null, created, now);
        assertThat(d.decision()).isEqualTo(Decision.RUN);
        assertThat(d.due()).isEqualTo(MON.atTime(7, 0));
        // đã chạy lúc 07:00:20 → lần tick sau không chạy lại
        assertThat(ScheduleCalc.decide(MON_FRI, null, T0700, now, created, now.plusSeconds(20)).decision()).isEqualTo(Decision.NONE);
    }

    @Test
    void weekly_lateMoreThan5Minutes_isMissed() {
        LocalDateTime now = MON.atTime(7, 5, 1);
        var d = ScheduleCalc.decide(MON_FRI, null, T0700, null, MON.minusDays(7).atStartOfDay(), now);
        assertThat(d.decision()).isEqualTo(Decision.MISSED);
        assertThat(d.due()).isEqualTo(MON.atTime(7, 0));
        // sau khi ghi "bỏ lỡ" (last_run_at = due) → không lặp lại
        assertThat(ScheduleCalc.decide(MON_FRI, null, T0700, d.due(), null, now).decision()).isEqualTo(Decision.NONE);
    }

    @Test
    void serverDownOverWeekend_onlyLatestDueConsidered() {
        // Server tắt từ thứ Sáu tới Thứ Hai 08:00 → mốc gần nhất là Thứ Hai 07:00 → bỏ lỡ (không chạy bù)
        LocalDateTime now = MON.atTime(8, 0);
        var d = ScheduleCalc.decide(MON_FRI, null, T0700, MON.minusDays(3).atTime(7, 0), null, now);
        assertThat(d.decision()).isEqualTo(Decision.MISSED);
        assertThat(d.due()).isEqualTo(MON.atTime(7, 0));
    }

    @Test
    void notOnSelectedDay_none() {
        LocalDate sat = MON.plusDays(5);
        // T7: mốc gần nhất là Thứ Sáu 07:00 (đã chạy)
        assertThat(ScheduleCalc.lastDue(MON_FRI, null, T0700, sat.atTime(7, 1))).isEqualTo(MON.plusDays(4).atTime(7, 0));
        assertThat(ScheduleCalc.decide(MON_FRI, null, T0700, MON.plusDays(4).atTime(7, 0, 5), null, sat.atTime(7, 1)).decision())
                .isEqualTo(Decision.NONE);
    }

    @Test
    void createdAfterTodayDue_doesNotCatchUp() {
        // tạo lúc 07:02 một lịch 07:00 → không chạy bù hôm nay, không báo bỏ lỡ
        LocalDateTime created = MON.atTime(7, 2);
        assertThat(ScheduleCalc.decide(MON_FRI, null, T0700, null, created, MON.atTime(7, 2, 30)).decision()).isEqualTo(Decision.NONE);
        assertThat(ScheduleCalc.nextRunAt(true, MON_FRI, null, T0700, null, created, MON.atTime(7, 2, 30)))
                .isEqualTo(MON.plusDays(1).atTime(7, 0));
        // hôm sau chạy bình thường
        assertThat(ScheduleCalc.decide(MON_FRI, null, T0700, null, created, MON.plusDays(1).atTime(7, 0, 10)).decision())
                .isEqualTo(Decision.RUN);
    }

    @Test
    void once_runThenNoNext() {
        LocalDate d = MON.plusDays(4);
        LocalDateTime created = MON.atTime(9, 0);
        assertThat(ScheduleCalc.decide(null, d, T0700, null, created, d.atTime(6, 59)).decision()).isEqualTo(Decision.NONE);
        assertThat(ScheduleCalc.nextRunAt(true, null, d, T0700, null, created, d.atTime(6, 59))).isEqualTo(d.atTime(7, 0));
        assertThat(ScheduleCalc.decide(null, d, T0700, null, created, d.atTime(7, 0)).decision()).isEqualTo(Decision.RUN);
        assertThat(ScheduleCalc.nextRunAt(true, null, d, T0700, d.atTime(7, 0, 5), created, d.atTime(7, 1))).isNull();
        assertThat(ScheduleCalc.nextRunAt(false, MON_FRI, null, T0700, null, created, d.atTime(6, 0))).isNull();
    }

    @Test
    void nextRunAt_pendingDueShownUntilRun() {
        LocalDateTime created = MON.minusDays(1).atStartOfDay();
        // 07:00:10, runner chưa kịp chạy → nextRunAt vẫn là 07:00 hôm nay
        assertThat(ScheduleCalc.nextRunAt(true, MON_FRI, null, T0700, null, created, MON.atTime(7, 0, 10))).isEqualTo(MON.atTime(7, 0));
        // Thứ Sáu sau 07:00 → Thứ Hai tuần sau
        assertThat(ScheduleCalc.nextRunAt(true, MON_FRI, null, T0700, MON.plusDays(4).atTime(7, 0), created, MON.plusDays(4).atTime(8, 0)))
                .isEqualTo(MON.plusDays(7).atTime(7, 0));
    }

    // ------------------------------------------------------------------ ScheduleService: kiểm lại quyền lúc chạy

    ScheduleRepository repo = mock(ScheduleRepository.class);
    ComputerRepository computers = mock(ComputerRepository.class);
    UserRepository users = mock(UserRepository.class);
    RoomAccessService access = mock(RoomAccessService.class);
    CommandService commands = mock(CommandService.class);
    AuditService audit = mock(AuditService.class);
    ComputerStatusPublisher publisher = mock(ComputerStatusPublisher.class);
    SessionRegistry registry = new SessionRegistry();
    ScheduleService svc = new ScheduleService(repo, computers, mock(ExamRepository.class), users, registry, access, commands,
            mock(ExamService.class), mock(ClassSessionService.class), mock(AppPolicyService.class), audit, publisher,
            "Asia/Ho_Chi_Minh");

    Schedule schedule;

    @BeforeEach
    void setUp() {
        svc.setClock(Clock.fixed(MON.atTime(7, 0, 30).atZone(ZoneId.of("Asia/Ho_Chi_Minh")).toInstant(), ZoneId.of("Asia/Ho_Chi_Minh")));
        schedule = new Schedule();
        schedule.setId(5);
        schedule.setRoomId(1);
        schedule.setName("Khóa đầu giờ");
        schedule.setAction(ScheduleAction.LOCK_SCREEN);
        schedule.setDaysOfWeek((short) MON_FRI);
        schedule.setRunTime(T0700);
        schedule.setCreatedBy(2);
        schedule.setCreatedAt(MON.minusDays(1).atStartOfDay());
        when(repo.findById(5)).thenReturn(Optional.of(schedule));
        when(repo.save(any(Schedule.class))).thenAnswer(i -> i.getArgument(0));
        Computer c = new Computer();
        ReflectionTestUtils.setField(c, "id", 11);
        c.setRoomId(1);
        when(computers.findByRoomIdOrderByComputerNameAsc(1)).thenReturn(List.of(c));
        when(commands.dispatch(any(), any(), any())).thenReturn(new CommandResult(true, List.of(11), List.of(), List.of(), "ok"));
    }

    private User user(int id, String name, Role role) {
        User u = new User();
        ReflectionTestUtils.setField(u, "id", id);
        u.setUsername(name);
        u.setRole(role);
        return u;
    }

    @Test
    void runsAsCreator_withScheduleTag_andPublishes() {
        when(users.findById(2)).thenReturn(Optional.of(user(2, "teacher", Role.ROLE_TEACHER)));
        when(users.existsById(2)).thenReturn(true);
        when(access.canAccessRoom(2, 1)).thenReturn(true);
        assertThat(svc.runIfDue(schedule)).isEqualTo(Decision.RUN);
        ArgumentCaptor<AuthUser> actor = ArgumentCaptor.forClass(AuthUser.class);
        ArgumentCaptor<CommandRequest> req = ArgumentCaptor.forClass(CommandRequest.class);
        verify(commands).dispatch(req.capture(), actor.capture(), eq("schedule=#5"));
        assertThat(actor.getValue().id()).isEqualTo(2);
        assertThat(req.getValue().command()).isEqualTo("LOCK_SCREEN");
        assertThat(req.getValue().targetComputerIds()).containsExactly(11);
        assertThat(schedule.getLastResult()).startsWith("Đã gửi 1 máy");
        assertThat(schedule.getLastRunAt()).isEqualTo(MON.atTime(7, 0, 30));
        verify(audit).log(eq(2), isNull(), eq("SCHEDULE_RUN"), contains("schedule=#5"));
        verify(publisher).send(eq("/topic/schedules"), eq(1), any());
        // tick ngay sau đó: đã chạy → không chạy lại
        assertThat(svc.runIfDue(schedule)).isEqualTo(Decision.NONE);
        verify(commands, times(1)).dispatch(any(), any(), any());
    }

    @Test
    void creatorLostRoomAssignment_doesNotRun() {
        when(users.findById(2)).thenReturn(Optional.of(user(2, "teacher", Role.ROLE_TEACHER)));
        when(access.canAccessRoom(2, 1)).thenReturn(false);
        svc.runIfDue(schedule);
        verifyNoInteractions(commands);
        assertThat(schedule.getLastResult()).contains("không còn được phân công");
    }

    @Test
    void creatorDeleted_doesNotRun() {
        when(users.findById(2)).thenReturn(Optional.empty());
        svc.runIfDue(schedule);
        verifyNoInteractions(commands);
        assertThat(schedule.getLastResult()).contains("không còn tồn tại");
    }

    @Test
    void shutdownByNonAdmin_doesNotRun_andSkipsInExamCountedInResult() {
        schedule.setAction(ScheduleAction.SHUTDOWN);
        when(users.findById(2)).thenReturn(Optional.of(user(2, "teacher", Role.ROLE_TEACHER)));
        when(access.canAccessRoom(2, 1)).thenReturn(true);
        svc.runIfDue(schedule);
        verifyNoInteractions(commands);
        assertThat(schedule.getLastResult()).contains("chỉ quản trị viên");

        // ADMIN: chỉ máy online, kết quả nêu số máy đang thi bị bỏ qua
        schedule.setLastRunAt(null);
        schedule.setCreatedBy(1);
        when(users.findById(1)).thenReturn(Optional.of(user(1, "admin", Role.ROLE_ADMIN)));
        when(access.canAccessRoom(1, 1)).thenReturn(true);
        registry.register(new RecordingSession(11, "00:00:00:00:00:11", 1, "PC11"));
        when(commands.dispatch(any(), any(), any())).thenReturn(new CommandResult(true, List.of(), List.of(), List.of(11), "x"));
        svc.runIfDue(schedule);
        assertThat(schedule.getLastResult()).isEqualTo("Đã gửi 0 máy, bỏ qua 1 máy đang thi");
    }

    // ------------------------------------------------------------------ v1.14 (ADR-018): ADMIN không điều hành giảng dạy

    static final AuthUser ADMIN = new AuthUser(1, "admin", "ROLE_ADMIN");
    static final AuthUser TEACHER = new AuthUser(2, "teacher", "ROLE_TEACHER");

    private static vn.edu.vku.labmaster.dto.ScheduleDtos.ScheduleRequest req(String action) {
        return new vn.edu.vku.labmaster.dto.ScheduleDtos.ScheduleRequest(1, "Lịch", action, List.of(1, 2, 3), null, "07:00",
                null, null, null);
    }

    private static void assertTeachingForbidden(org.assertj.core.api.ThrowableAssert.ThrowingCallable call) {
        org.assertj.core.api.Assertions.assertThatThrownBy(call)
                .isInstanceOfSatisfying(vn.edu.vku.labmaster.dto.ApiException.class, e -> {
                    assertThat(e.status()).isEqualTo(org.springframework.http.HttpStatus.FORBIDDEN);
                    assertThat(e.error()).isEqualTo("FORBIDDEN");
                    assertThat(e.getMessage()).isEqualTo(RoomAccessService.TEACHING_FORBIDDEN_MESSAGE);
                });
    }

    @Test
    void teachingActions_areExactlyTheSix() {
        assertThat(java.util.Arrays.stream(ScheduleAction.values()).filter(ScheduleAction::isTeaching))
                .containsExactlyInAnyOrder(ScheduleAction.START_EXAM, ScheduleAction.END_EXAM, ScheduleAction.START_SESSION,
                        ScheduleAction.END_SESSION, ScheduleAction.FOCUS_ON, ScheduleAction.FOCUS_OFF);
    }

    @Test
    void admin_cannotCreateTeachingSchedule_butCanCreateInfrastructureOne() {
        for (String a : List.of("START_SESSION", "END_SESSION", "FOCUS_ON", "FOCUS_OFF", "START_EXAM", "END_EXAM")) {
            assertTeachingForbidden(() -> svc.create(req(a), ADMIN));
        }
        verify(repo, never()).save(any());
        when(repo.save(any(Schedule.class))).thenAnswer(i -> {
            Schedule x = i.getArgument(0);
            if (x.getId() == null) x.setId(9);
            return x;
        });
        assertThat(svc.create(req("LOCK_SCREEN"), ADMIN).action()).isEqualTo("LOCK_SCREEN");
        // TEACHER tạo lịch giảng dạy bình thường
        assertThat(svc.create(req("START_SESSION"), TEACHER).action()).isEqualTo("START_SESSION");
    }

    @Test
    void admin_cannotUpdateToggleOrRunNowTeachingSchedule_butCanDeleteIt() {
        schedule.setAction(ScheduleAction.FOCUS_OFF);
        assertTeachingForbidden(() -> svc.update(5, req("FOCUS_OFF"), ADMIN));
        // bật/tắt nhanh = PUT với enabled mới – cũng bị chặn
        var toggle = new vn.edu.vku.labmaster.dto.ScheduleDtos.ScheduleRequest(1, "Lịch", "FOCUS_OFF", List.of(1), null,
                "07:00", null, null, false);
        assertTeachingForbidden(() -> svc.update(5, toggle, ADMIN));
        assertTeachingForbidden(() -> svc.runNow(5, ADMIN));
        // đổi lịch hạ tầng thành lịch giảng dạy cũng bị chặn
        schedule.setAction(ScheduleAction.LOCK_SCREEN);
        assertTeachingForbidden(() -> svc.update(5, req("START_SESSION"), ADMIN));
        verify(repo, never()).save(any());
        assertThat(schedule.isEnabled()).isTrue();

        schedule.setAction(ScheduleAction.FOCUS_OFF);
        svc.delete(5, ADMIN); // dọn dẹp: ADMIN vẫn xóa được
        verify(repo).delete(schedule);
    }

    @Test
    void teachingScheduleWhoseCreatorIsNowAdmin_doesNotRun() {
        schedule.setAction(ScheduleAction.START_SESSION);
        schedule.setCreatedBy(1);
        when(users.findById(1)).thenReturn(Optional.of(user(1, "admin", Role.ROLE_ADMIN)));
        when(access.canAccessRoom(1, 1)).thenReturn(true);
        svc.runIfDue(schedule);
        verifyNoInteractions(commands);
        assertThat(schedule.getLastResult()).startsWith("Không chạy: " + RoomAccessService.TEACHING_FORBIDDEN_MESSAGE)
                .contains("admin");
    }

    @Test
    void missed_recordsMessage_andDisablesOneShot() {
        svc.setClock(Clock.fixed(MON.atTime(7, 30).atZone(ZoneId.of("Asia/Ho_Chi_Minh")).toInstant(), ZoneId.of("Asia/Ho_Chi_Minh")));
        schedule.setDaysOfWeek(null);
        schedule.setRunDate(MON);
        assertThat(svc.runIfDue(schedule)).isEqualTo(Decision.MISSED);
        verifyNoInteractions(commands);
        assertThat(schedule.getLastResult()).isEqualTo("Bỏ lỡ lúc 07:00 (máy chủ không chạy)");
        assertThat(schedule.getLastRunAt()).isEqualTo(MON.atTime(7, 0));
        assertThat(schedule.isEnabled()).isFalse();
    }
}
