package vn.edu.vku.labmaster.service;

import com.fasterxml.jackson.databind.JsonNode;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.springframework.messaging.simp.SimpMessageHeaderAccessor;
import org.springframework.messaging.simp.SimpMessageType;
import org.springframework.messaging.support.MessageBuilder;
import org.springframework.test.util.ReflectionTestUtils;
import vn.edu.vku.labmaster.dto.ActivityDtos.ActiveAppDto;
import vn.edu.vku.labmaster.dto.ActivityDtos.AppSegment;
import vn.edu.vku.labmaster.dto.ActivityDtos.Timeline;
import vn.edu.vku.labmaster.dto.ActivityDtos.TopApp;
import vn.edu.vku.labmaster.dto.ActivityDtos.UsbEventDto;
import vn.edu.vku.labmaster.dto.ApiException;
import vn.edu.vku.labmaster.entity.*;
import vn.edu.vku.labmaster.repository.*;
import vn.edu.vku.labmaster.security.RoomAccessService;
import vn.edu.vku.labmaster.security.StompAuthInterceptor;
import vn.edu.vku.labmaster.security.StompDestinations;
import vn.edu.vku.labmaster.security.StompDestinations.Kind;
import vn.edu.vku.labmaster.security.StompSessionUsers;
import vn.edu.vku.labmaster.tcp.Json;
import vn.edu.vku.labmaster.tcp.Opcode;
import vn.edu.vku.labmaster.tcp.Packet;
import vn.edu.vku.labmaster.tcp.RecordingSession;
import vn.edu.vku.labmaster.tcp.SessionRegistry;
import vn.edu.vku.labmaster.tcp.handler.RemoteInfoHandler;
import vn.edu.vku.labmaster.tcp.handler.UsbEventHandler;
import vn.edu.vku.labmaster.websocket.ComputerStatusPublisher;
import vn.edu.vku.labmaster.websocket.RemoteInputController;

import java.nio.charset.StandardCharsets;
import java.time.LocalDateTime;
import java.util.*;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

/** v1.12 – Giám sát chuyên sâu & Điều khiển nâng cao (docs/01 0x0017–0x001B, 0x00A0; docs/03 Mục 17) – không cần DB. */
class V112ActivityTest {

    static final LocalDateTime T0 = LocalDateTime.of(2026, 11, 29, 9, 0, 0);

    ActivityLog activity = mock(ActivityLog.class);
    ActivityTracker tracker = new ActivityTracker(activity);
    LocalDateTime now = T0;
    Integer sessionId = 40;

    @BeforeEach
    void setUp() {
        when(activity.now()).thenAnswer(inv -> now);
        when(activity.cachedSessionId(any())).thenAnswer(inv -> sessionId);
    }

    static JsonNode j(String s) {
        try {
            return Json.MAPPER.readTree(s);
        } catch (Exception e) {
            throw new IllegalStateException(e);
        }
    }

    private void sample(int atSec, String process, String title, Integer idle) {
        now = T0.plusSeconds(atSec);
        tracker.onSample(12, 1, process == null ? null : new ActiveAppDto(process, title), idle);
    }

    private List<AppUsage> written() {
        ArgumentCaptor<AppUsage> c = ArgumentCaptor.forClass(AppUsage.class);
        verify(activity, atLeast(0)).appUsage(c.capture());
        return c.getAllValues();
    }

    // ------------------------------------------------------------------ đoạn ứng dụng

    @Test
    void segment_processChange_closesOldAtNewSample_andOpensNew() {
        sample(0, "Code.exe", "main.cpp", 0);
        sample(2, "Code.exe", "main.cpp", 0);
        sample(20, "chrome.exe", "Google", 0);
        List<AppUsage> w = written();
        assertThat(w).hasSize(1);
        AppUsage a = w.get(0);
        assertThat(a.getProcessName()).isEqualTo("Code.exe");
        assertThat(a.getStartedAt()).isEqualTo(T0);
        assertThat(a.getEndedAt()).isEqualTo(T0.plusSeconds(20));
        assertThat(a.getSeconds()).isEqualTo(20);
        assertThat(a.getSessionId()).isEqualTo(40);
        assertThat(a.getRoomId()).isEqualTo(1);
        ActivityTracker.OpenSegment open = tracker.openSegment(12);
        assertThat(open.process()).isEqualTo("chrome.exe");
        assertThat(open.startedAt()).isEqualTo(T0.plusSeconds(20));
    }

    @Test
    void segment_shorterThan5s_notWritten() {
        sample(0, "Code.exe", null, 0);
        sample(4, "chrome.exe", null, 0); // Code 4 s → bỏ
        sample(9, "Code.exe", null, 0);   // chrome 5 s → ghi
        List<AppUsage> w = written();
        assertThat(w).extracting(AppUsage::getProcessName).containsExactly("chrome.exe");
        assertThat(w.get(0).getSeconds()).isEqualTo(5);
    }

    @Test
    void segment_titleOnlyChange_doesNotSplit_keepsLastTitle_caseInsensitiveProcess() {
        sample(0, "Code.exe", "a.cpp", 0);
        sample(10, "code.EXE", "b.cpp", 0);
        sample(20, "Code.exe", null, 0); // tiêu đề null → giữ tiêu đề cũ
        verify(activity, never()).appUsage(any());
        sample(30, "chrome.exe", "x", 0);
        List<AppUsage> w = written();
        assertThat(w).hasSize(1);
        assertThat(w.get(0).getWindowTitle()).isEqualTo("b.cpp");
        assertThat(w.get(0).getSeconds()).isEqualTo(30);
    }

    @Test
    void segment_gapOver10Minutes_closesAtLastSample() {
        sample(0, "Code.exe", null, 0);
        sample(10, "Code.exe", null, 0);
        sample(10 + 601, "Code.exe", null, 0); // > 10 phút không có mẫu
        List<AppUsage> w = written();
        assertThat(w).hasSize(1);
        assertThat(w.get(0).getEndedAt()).isEqualTo(T0.plusSeconds(10));
        assertThat(tracker.openSegment(12).startedAt()).isEqualTo(T0.plusSeconds(611));
    }

    @Test
    void segment_exactly10MinutesGap_doesNotSplit() {
        sample(0, "Code.exe", null, 0);
        sample(600, "Code.exe", null, 0);
        verify(activity, never()).appUsage(any());
    }

    @Test
    void segment_sweep_closesStaleSegment() {
        sample(0, "Code.exe", null, 0);
        sample(30, "Code.exe", null, 0);
        now = T0.plusSeconds(30 + 700);
        tracker.sweep();
        assertThat(written()).extracting(AppUsage::getSeconds).containsExactly(30);
        assertThat(tracker.openSegment(12)).isNull();
    }

    @Test
    void segment_offline_closesAtLastSample_andForgetsLatest() {
        sample(0, "Code.exe", "x", 3);
        sample(30, "Code.exe", "x", 5);
        now = T0.plusSeconds(42); // OfflineScanner phát hiện muộn ~10 s
        tracker.onDisconnect(12, 1);
        List<AppUsage> w = written();
        assertThat(w).hasSize(1);
        assertThat(w.get(0).getEndedAt()).isEqualTo(T0.plusSeconds(30));
        assertThat(tracker.latest(12)).isNull();
        assertThat(tracker.openSegment(12)).isNull();
    }

    @Test
    void segment_nullApp_closes_andSessionChange_splits() {
        sample(0, "Code.exe", null, 0);
        sample(10, null, null, 0); // màn hình khóa Windows
        assertThat(written()).extracting(AppUsage::getSeconds).containsExactly(10);
        assertThat(tracker.openSegment(12)).isNull();

        sample(20, "Code.exe", null, 0);
        sessionId = 41; // buổi đổi
        sample(30, "Code.exe", null, 0);
        List<AppUsage> w = written();
        assertThat(w).hasSize(2);
        assertThat(w.get(1).getSessionId()).isEqualTo(40);
        assertThat(tracker.openSegment(12).sessionId()).isEqualTo(41);
    }

    // ------------------------------------------------------------------ rảnh

    @Test
    void idle_startAbove300_endBelow60_withHysteresis() {
        sample(0, "Code.exe", null, 200);
        sample(10, "Code.exe", null, 300); // chưa vượt 300
        verify(activity, never()).record(anyInt(), any(), any(), any(), any(), any());
        sample(20, "Code.exe", null, 301);
        verify(activity).record(12, 1, ActivityType.IDLE_START, ActivitySeverity.INFO, null, T0.plusSeconds(20).minusSeconds(301));
        assertThat(tracker.isIdle(12)).isTrue();
        sample(30, "Code.exe", null, 900); // vẫn rảnh → không ghi lại
        sample(40, "Code.exe", null, 60);  // 60 chưa < 60
        verify(activity, times(1)).record(anyInt(), any(), any(), any(), any(), any());
        sample(50, "Code.exe", null, 59);
        verify(activity).record(12, 1, ActivityType.IDLE_END, ActivitySeverity.INFO, null, T0.plusSeconds(50));
        assertThat(tracker.isIdle(12)).isFalse();
        sample(60, "Code.exe", null, null); // không biết → giữ nguyên
        verify(activity, times(2)).record(anyInt(), any(), any(), any(), any(), any());
    }

    @Test
    void idle_offlineWhileIdle_closesIdlePair() {
        sample(0, "Code.exe", null, 400);
        now = T0.plusSeconds(15);
        tracker.onDisconnect(12, 1);
        verify(activity).record(12, 1, ActivityType.IDLE_END, ActivitySeverity.INFO, null, T0);
    }

    @Test
    void latest_keepsValues() {
        sample(0, "Code.exe", "t", 12);
        assertThat(tracker.latest(12)).isEqualTo(new ActivityTracker.Latest(new ActiveAppDto("Code.exe", "t"), 12));
        assertThat(tracker.latest(99)).isNull();
    }

    @Test
    void openApps_v122_parsedKeptAndClearedOnDisconnect() throws Exception {
        JsonNode n = new com.fasterxml.jackson.databind.ObjectMapper().readTree(
                "[{\"process\":\"Zalo.exe\",\"title\":\"Zalo\"},{\"process\":\"\"},7,{\"process\":\"chrome.exe\",\"title\":\"ChatGPT\"}]");
        java.util.List<ActiveAppDto> apps = ActivityTracker.parseOpenApps(n);
        assertThat(apps).containsExactly(new ActiveAppDto("Zalo.exe", "Zalo"), new ActiveAppDto("chrome.exe", "ChatGPT"));
        assertThat(ActivityTracker.parseOpenApps(null)).isNull();
        assertThat(ActivityTracker.parseOpenApps(new com.fasterxml.jackson.databind.ObjectMapper().readTree("{}"))).isNull();

        StringBuilder many = new StringBuilder("[");
        for (int i = 0; i < 30; i++) many.append(i == 0 ? "" : ",").append("{\"process\":\"p").append(i).append(".exe\"}");
        assertThat(ActivityTracker.parseOpenApps(new com.fasterxml.jackson.databind.ObjectMapper().readTree(many + "]")))
                .hasSize(ActivityTracker.MAX_OPEN_APPS);

        tracker.onOpenApps(12, apps); // chưa có mẫu → bỏ qua
        assertThat(tracker.latest(12)).isNull();
        sample(0, "Code.exe", "t", 3);
        tracker.onOpenApps(12, apps);
        assertThat(tracker.latest(12).openApps()).isEqualTo(apps);
        tracker.onDisconnect(12, 1);
        assertThat(tracker.latest(12)).isNull();
    }

    @Test
    void parse_activeApp_andIdle() {
        assertThat(ActivityTracker.parseActiveApp(j("{\"process\":\" Code.exe \",\"title\":\"main.cpp\"}")))
                .isEqualTo(new ActiveAppDto("Code.exe", "main.cpp"));
        assertThat(ActivityTracker.parseActiveApp(j("{\"process\":\"a.exe\",\"title\":\"\"}")).title()).isNull();
        assertThat(ActivityTracker.parseActiveApp(j("{\"process\":\"\"}"))).isNull();
        assertThat(ActivityTracker.parseActiveApp(j("{\"process\":5}"))).isNull();
        assertThat(ActivityTracker.parseActiveApp(j("null"))).isNull();
        assertThat(ActivityTracker.parseActiveApp(null)).isNull();
        ActiveAppDto big = ActivityTracker.parseActiveApp(j("{\"process\":\"" + "p".repeat(100) + "\",\"title\":\"" + "t".repeat(300) + "\"}"));
        assertThat(big.process()).hasSize(80);
        assertThat(big.title()).hasSize(200);
        assertThat(ActivityTracker.parseIdleSeconds(j("12"))).isEqualTo(12);
        assertThat(ActivityTracker.parseIdleSeconds(j("12.7"))).isEqualTo(12);
        assertThat(ActivityTracker.parseIdleSeconds(j("-1"))).isNull();
        assertThat(ActivityTracker.parseIdleSeconds(j("\"5\""))).isNull();
        assertThat(ActivityTracker.parseIdleSeconds(null)).isNull();
    }

    @Test
    void metricService_passesActivityToTracker_andEvent() {
        ComputerStatusPublisher publisher = mock(ComputerStatusPublisher.class);
        MetricService ms = new MetricService(mock(SystemMetricRepository.class), publisher, mock(AlertService.class));
        ms.setV112(tracker);
        RecordingSession s = new RecordingSession(12, "AA:BB:CC:DD:EE:12", 1, "PC12");
        ms.record(s, 10, 20, 30, null, new ActiveAppDto("Code.exe", "x"), 7);
        @SuppressWarnings("unchecked")
        ArgumentCaptor<Map<String, Object>> ev = ArgumentCaptor.forClass(Map.class);
        verify(publisher).send(eq("/topic/computers/metrics"), eq(1), ev.capture());
        assertThat(ev.getValue()).containsEntry("activeApp", new ActiveAppDto("Code.exe", "x")).containsEntry("idleSeconds", 7);
        assertThat(tracker.latest(12).idleSeconds()).isEqualTo(7);
        ms.record(s, 10, 20, 30); // Agent cũ
        verify(publisher, times(2)).send(eq("/topic/computers/metrics"), eq(1), ev.capture());
        assertThat(ev.getValue()).containsEntry("activeApp", null).containsEntry("idleSeconds", null);
    }

    // ------------------------------------------------------------------ USB_EVENT

    @Test
    void usb_parse_validation() {
        UsbEventHandler.UsbEvent e = UsbEventHandler.parse(j("{\"action\":\"insert\",\"deviceClass\":\"STORAGE\","
                + "\"name\":\"SanDisk\",\"vid\":\"0781\",\"pid\":\"55zz\",\"instanceId\":\"USBSTOR\\\\DISK\"}"));
        assertThat(e.action()).isEqualTo("INSERT");
        assertThat(e.vid()).isEqualTo("0781");
        assertThat(e.pid()).isNull(); // không phải 4 hex
        assertThat(UsbEventHandler.parse(j("{\"action\":\"PLUG\",\"deviceClass\":\"STORAGE\"}"))).isNull();
        assertThat(UsbEventHandler.parse(j("{\"action\":\"INSERT\",\"deviceClass\":\"FLOPPY\"}"))).isNull();
        assertThat(UsbEventHandler.parse(j("[]"))).isNull();
        assertThat(UsbEventHandler.parse(j("{\"action\":\"REMOVE\",\"deviceClass\":\"HID\"}")).name()).isEqualTo("(không rõ tên)");
        assertThat(UsbEventHandler.parse(j("{\"action\":\"INSERT\",\"deviceClass\":\"HID\",\"name\":\"" + "n".repeat(200) + "\"}"))
                .name()).hasSize(120);
    }

    @Test
    void usb_severityMapping() {
        assertThat(UsbEventHandler.severity("INSERT", "STORAGE")).isEqualTo(ActivitySeverity.WARN);
        assertThat(UsbEventHandler.severity("INSERT", "PHONE")).isEqualTo(ActivitySeverity.WARN);
        assertThat(UsbEventHandler.severity("INSERT", "BLUETOOTH")).isEqualTo(ActivitySeverity.WARN);
        assertThat(UsbEventHandler.severity("INSERT", "NETWORK")).isEqualTo(ActivitySeverity.CRIT);
        for (String c : List.of("HID", "AUDIO", "CAMERA", "OTHER")) {
            assertThat(UsbEventHandler.severity("INSERT", c)).isEqualTo(ActivitySeverity.INFO);
        }
        assertThat(UsbEventHandler.severity("REMOVE", "NETWORK")).isEqualTo(ActivitySeverity.INFO);
    }

    @Test
    void usb_handler_recordsAndPublishesEvent() throws Exception {
        ComputerStatusPublisher publisher = mock(ComputerStatusPublisher.class);
        UsbEventHandler h = new UsbEventHandler(activity, publisher);
        RecordingSession s = new RecordingSession(12, "AA:BB:CC:DD:EE:12", 1, "LAB01-PC12");
        h.handle(s, new Packet(Opcode.USB_EVENT, "{\"action\":\"INSERT\",\"deviceClass\":\"NETWORK\",\"name\":\"TP-Link\"}"
                .getBytes(StandardCharsets.UTF_8)));
        verify(activity).record(s, ActivityType.USB_IN, ActivitySeverity.CRIT, "NETWORK · TP-Link");
        @SuppressWarnings("unchecked")
        ArgumentCaptor<Map<String, Object>> ev = ArgumentCaptor.forClass(Map.class);
        verify(publisher).send(eq("/topic/computers/events"), eq(1), ev.capture());
        assertThat(ev.getValue()).containsEntry("type", "USB").containsEntry("action", "INSERT")
                .containsEntry("deviceClass", "NETWORK").containsEntry("severity", "CRIT")
                .containsEntry("computerName", "LAB01-PC12").containsKeys("at", "roomId", "computerId");
        h.handle(s, new Packet(Opcode.USB_EVENT, "{\"action\":\"EJECT\",\"deviceClass\":\"STORAGE\"}".getBytes(StandardCharsets.UTF_8)));
        verify(publisher, times(1)).send(any(), any(), any());
        assertThat(Opcode.name(Opcode.USB_EVENT)).isEqualTo("USB_EVENT");
        assertThat(Opcode.USB_EVENT).isEqualTo(0x00A0);
        assertThat(List.of(Opcode.REMOTE_INFO, Opcode.REMOTE_MONITOR, Opcode.CLIPBOARD_SET, Opcode.CLIPBOARD_GET, Opcode.CLIPBOARD_DATA))
                .containsExactly(0x0017, 0x0018, 0x0019, 0x001A, 0x001B);
    }

    // ------------------------------------------------------------------ timeline (tính toán thuần)

    static ActivityTimelineService.Mark on(int sec) { return new ActivityTimelineService.Mark(T0.plusSeconds(sec), true); }
    static ActivityTimelineService.Mark off(int sec) { return new ActivityTimelineService.Mark(T0.plusSeconds(sec), false); }

    @Test
    void window_defaults_limits() {
        var w = ActivityTimelineService.resolveWindow(null, null, T0);
        assertThat(w.from()).isEqualTo(T0.toLocalDate().atStartOfDay());
        assertThat(w.to()).isEqualTo(T0);
        // to trong tương lai → cắt về bây giờ
        assertThat(ActivityTimelineService.resolveWindow(T0.minusHours(2), T0.plusDays(1), T0).to()).isEqualTo(T0);
        // to = 00:00 (ngày) → cả ngày trước đó
        var day = ActivityTimelineService.resolveWindow(null, T0.toLocalDate().atStartOfDay(), T0);
        assertThat(day.from()).isEqualTo(T0.toLocalDate().minusDays(1).atStartOfDay());
        assertThat(ActivityTimelineService.resolveWindow(T0.minusDays(7), T0, T0).from()).isEqualTo(T0.minusDays(7));
        assertThatThrownBy(() -> ActivityTimelineService.resolveWindow(T0.minusDays(7).minusSeconds(1), T0, T0))
                .isInstanceOf(ApiException.class).hasMessageContaining("7 ngày");
        assertThatThrownBy(() -> ActivityTimelineService.resolveWindow(T0, T0, T0)).isInstanceOf(ApiException.class);
        assertThatThrownBy(() -> ActivityTimelineService.parse("hôm qua", "from", false)).isInstanceOf(ApiException.class);
        assertThat(ActivityTimelineService.parse("2026-11-28", "to", true)).isEqualTo(LocalDateTime.of(2026, 11, 29, 0, 0));
        assertThat(ActivityTimelineService.parse("2026-11-28T07:00", "from", false)).isEqualTo(LocalDateTime.of(2026, 11, 28, 7, 0));
        // buổi đang mở → tới bây giờ
        var sw = ActivityTimelineService.sessionWindow(T0.minusHours(1), null, T0);
        assertThat(sw.from()).isEqualTo(T0.minusHours(1));
        assertThat(sw.to()).isEqualTo(T0);
        assertThat(ActivityTimelineService.sessionWindow(T0.minusHours(3), T0.minusHours(1), T0).to()).isEqualTo(T0.minusHours(1));
    }

    @Test
    void pairedSeconds_pairs_clip_initialState_duplicates() {
        LocalDateTime from = T0, to = T0.plusSeconds(1000);
        // [100,300] + [500, mở → openEnd 800]
        assertThat(ActivityTimelineService.pairedSeconds(false, List.of(on(100), off(300), on(500)), from, to, T0.plusSeconds(800)))
                .isEqualTo(200 + 300);
        // đang mở từ trước khoảng → tính từ from; mốc mở trùng bị bỏ qua
        assertThat(ActivityTimelineService.pairedSeconds(true, List.of(on(50), off(200)), from, to, to)).isEqualTo(200);
        // mốc đóng khi đang đóng → bỏ qua
        assertThat(ActivityTimelineService.pairedSeconds(false, List.of(off(10), on(20), off(30)), from, to, to)).isEqualTo(10);
        // mốc nằm ngoài khoảng bị kẹp (IDLE_START at = now − idle có thể trước from)
        assertThat(ActivityTimelineService.pairedSeconds(false, List.of(on(-100), off(60)), from, to, to)).isEqualTo(60);
        assertThat(ActivityTimelineService.pairedSeconds(false, List.of(), from, to, to)).isZero();
        assertThat(ActivityTimelineService.pairedSeconds(true, List.of(), from, to, to)).isEqualTo(1000);
        // openEnd: offline → last_heartbeat trong khoảng
        assertThat(ActivityTimelineService.openEnd(false, T0.plusSeconds(400), from, to)).isEqualTo(T0.plusSeconds(400));
        assertThat(ActivityTimelineService.openEnd(true, T0.plusSeconds(400), from, to)).isEqualTo(to);
        assertThat(ActivityTimelineService.openEnd(false, T0.plusSeconds(5000), from, to)).isEqualTo(to);
    }

    @Test
    void clipApps_andTopApps() {
        LocalDateTime from = T0, to = T0.plusSeconds(1000);
        List<AppSegment> raw = new ArrayList<>(List.of(
                new AppSegment("Code.exe", "a", T0.minusSeconds(100), T0.plusSeconds(200), 300), // cắt đầu → 200
                new AppSegment("chrome.exe", "b", T0.plusSeconds(200), T0.plusSeconds(500), 300),
                new AppSegment("code.exe", "c", T0.plusSeconds(900), T0.plusSeconds(1500), 600), // cắt cuối → 100
                new AppSegment("old.exe", "d", T0.minusSeconds(500), T0.minusSeconds(100), 400))); // ngoài khoảng
        List<AppSegment> c = ActivityTimelineService.clipApps(raw, from, to);
        assertThat(c).extracting(AppSegment::seconds).containsExactly(200L, 300L, 100L);
        assertThat(c.get(0).startedAt()).isEqualTo(from);
        assertThat(c.get(2).endedAt()).isEqualTo(to);
        // Code.exe + code.exe gộp (200 + 100); bằng giây → theo tên
        assertThat(ActivityTimelineService.topApps(c)).containsExactly(new TopApp("chrome.exe", 300), new TopApp("Code.exe", 300));

        List<AppSegment> many = new ArrayList<>();
        for (int i = 0; i < 15; i++) many.add(new AppSegment("p" + i + ".exe", null, T0, T0.plusSeconds(10 + i), 10 + i));
        List<TopApp> top = ActivityTimelineService.topApps(many);
        assertThat(top).hasSize(10);
        assertThat(top.get(0)).isEqualTo(new TopApp("p14.exe", 24));
    }

    @Test
    void timeline_endToEnd_withOpenSegment_andSummary() {
        ActivityEventRepository events = mock(ActivityEventRepository.class);
        AppUsageRepository apps = mock(AppUsageRepository.class);
        SessionRegistry registry = new SessionRegistry();
        RecordingSession s = new RecordingSession(12, "AA:BB:CC:DD:EE:12", 1, "LAB01-PC12");
        registry.register(s);
        ActivityTimelineService svc = new ActivityTimelineService(events, apps, mock(ClassSessionRepository.class),
                mock(ComputerRepository.class), registry, tracker);
        LocalDateTime nowT = T0.plusHours(2);
        svc.setClock(() -> nowT);

        // đoạn đang mở trong tracker: Code.exe từ T0+1h
        now = T0.plusHours(1);
        tracker.onSample(12, 1, new ActiveAppDto("Code.exe", "main.cpp"), 0);

        ActivityEvent online = new ActivityEvent(12, 1, 40, ActivityType.ONLINE, ActivitySeverity.INFO, null, T0.plusMinutes(10));
        ActivityEvent usb = new ActivityEvent(12, 1, 40, ActivityType.USB_IN, ActivitySeverity.WARN, "STORAGE · SanDisk", T0.plusMinutes(20));
        ActivityEvent idleS = new ActivityEvent(12, 1, 40, ActivityType.IDLE_START, ActivitySeverity.INFO, null, T0.plusMinutes(30));
        ActivityEvent idleE = new ActivityEvent(12, 1, 40, ActivityType.IDLE_END, ActivitySeverity.INFO, null, T0.plusMinutes(45));
        when(events.findInWindowDesc(eq(12), any(), any(), any())).thenReturn(List.of(idleE, idleS, usb, online));
        when(events.findLastBefore(eq(12), any(), any(), any())).thenReturn(List.of());
        when(events.findMarks(eq(12), eq(ActivityTimelineService.ONLINE_MARKS), any(), any())).thenReturn(List.of(online));
        when(events.findMarks(eq(12), eq(ActivityTimelineService.IDLE_MARKS), any(), any())).thenReturn(List.of(online, idleS, idleE));
        when(events.countInWindow(12, ActivityType.USB_IN, T0, nowT)).thenReturn(1L);
        AppUsage done = new AppUsage(12, 1, 40, "chrome.exe", "Google", T0.plusMinutes(10), T0.plusMinutes(40), 1800);
        when(apps.findOverlapping(eq(12), any(), any(), any())).thenReturn(List.of(done));

        Computer c = new Computer();
        ReflectionTestUtils.setField(c, "id", 12);
        c.setComputerName("LAB01-PC12");
        Timeline t = svc.timeline(c, T0.toString(), null, null);

        assertThat(t.from()).isEqualTo(T0);
        assertThat(t.to()).isEqualTo(nowT);
        assertThat(t.events()).extracting(e -> e.type()).containsExactly("ONLINE", "USB_IN", "IDLE_START", "IDLE_END");
        assertThat(t.apps()).extracting(AppSegment::process).containsExactly("chrome.exe", "Code.exe");
        assertThat(t.apps().get(1).seconds()).isEqualTo(3600); // đang mở → tính tới bây giờ
        assertThat(t.summary().onlineSeconds()).isEqualTo(110 * 60); // ONLINE lúc +10 phút, vẫn online
        assertThat(t.summary().idleSeconds()).isEqualTo(15 * 60);
        assertThat(t.summary().topApps()).containsExactly(new TopApp("Code.exe", 3600), new TopApp("chrome.exe", 1800));
        assertThat(t.summary().usbCount()).isEqualTo(1);
        assertThat(t.summary().violations()).isZero();
    }

    @Test
    void usbEvents_parseDetail_newestFirst() {
        ActivityEventRepository events = mock(ActivityEventRepository.class);
        ComputerRepository computers = mock(ComputerRepository.class);
        ActivityTimelineService svc = new ActivityTimelineService(events, mock(AppUsageRepository.class),
                mock(ClassSessionRepository.class), computers, new SessionRegistry(), tracker);
        ActivityEvent in = new ActivityEvent(12, 1, null, ActivityType.USB_IN, ActivitySeverity.WARN, "STORAGE · SanDisk · 32GB", T0);
        ActivityEvent out = new ActivityEvent(12, 1, null, ActivityType.USB_OUT, ActivitySeverity.INFO, "STORAGE · SanDisk · 32GB", T0.plusMinutes(1));
        when(events.findRoomEvents(eq(1), eq(ActivityTimelineService.USB_TYPES), any())).thenReturn(List.of(out, in));
        Computer c = new Computer();
        ReflectionTestUtils.setField(c, "id", 12);
        c.setComputerName("LAB01-PC12");
        when(computers.findAllById(any())).thenReturn(List.of(c));
        List<UsbEventDto> list = svc.usbEvents(1, 9999);
        assertThat(list).extracting(UsbEventDto::action).containsExactly("REMOVE", "INSERT");
        assertThat(list.get(1)).isEqualTo(new UsbEventDto(12, "LAB01-PC12", "INSERT", "STORAGE", "SanDisk · 32GB", "WARN", T0));
        verify(events).findRoomEvents(eq(1), any(), argThat(p -> p.getPageSize() == 500));
    }

    // ------------------------------------------------------------------ STOMP / Remote nâng cao

    @Test
    void stomp_newSendPaths_andInfoTopic() {
        assertThat(StompDestinations.parseSend("/app/remote/5/monitor")).isEqualTo(5);
        assertThat(StompDestinations.parseSend("/app/remote/5/clipboard")).isEqualTo(5);
        assertThat(StompDestinations.parseSend("/app/remote/5/clipboard-get")).isEqualTo(5);
        assertThat(StompDestinations.parseSend("/app/remote/5/input")).isEqualTo(5);
        assertThat(StompDestinations.parseSend("/app/remote/5/ack")).isEqualTo(5);
        for (String bad : List.of("/app/remote/5/clipboard-set", "/app/remote/5/clipboard/", "/app/remote/x/monitor",
                "/app/remote/5/info", "/topic/remote/5/info", "/app/remote/5/monitorx", "/app/remote/*/clipboard")) {
            assertThat(StompDestinations.parseSend(bad)).as(bad).isNull();
        }
        assertThat(StompDestinations.parseSubscribe("/topic/remote/7/info")).isEqualTo(new StompDestinations.Target(Kind.COMPUTER, 7));
        assertThat(StompDestinations.parseSubscribe("/topic/remote/7")).isEqualTo(new StompDestinations.Target(Kind.COMPUTER, 7));
        for (String bad : List.of("/topic/remote/7/info/", "/topic/remote/7/infos", "/topic/remote/*/info",
                "/topic/remote/7/info/x", "/topic/remote//info")) {
            assertThat(StompDestinations.parseSubscribe(bad)).as(bad).isNull();
        }
    }

    @Test
    void clipboard_lengthLimit_andMonitorIndex() {
        assertThat(RemoteInputController.parseClipboardText(body(Map.of("text", "x".repeat(65_536))))).hasSize(65_536);
        assertThat(RemoteInputController.parseClipboardText(body(Map.of("text", "x".repeat(65_537))))).isNull();
        assertThat(RemoteInputController.parseClipboardText(body(Map.of("text", "")))).isEmpty();
        assertThat(RemoteInputController.parseClipboardText(body(Map.of("text", 5)))).isNull();
        assertThat(RemoteInputController.parseClipboardText("nope".getBytes(StandardCharsets.UTF_8))).isNull();
        assertThat(RemoteInputController.parseMonitorIndex(body(Map.of("index", 1)))).isEqualTo(1);
        assertThat(RemoteInputController.parseMonitorIndex(body(Map.of("index", 16)))).isNull();
        assertThat(RemoteInputController.parseMonitorIndex(body(Map.of("index", -1)))).isNull();
        assertThat(RemoteInputController.parseMonitorIndex(body(Map.of("index", "1")))).isNull();
    }

    static byte[] body(Object o) {
        return Json.bytes(o);
    }

    /** Dựng controller + 1 phiên remote của user 2 / client "c1" với máy 12 (phòng 1). */
    private record RemoteFixture(RemoteInputController ctl, RecordingSession pc, ComputerRepository computers,
                                 RemoteSessionManager remote, SimpMessageHeaderAccessor owner, SimpMessageHeaderAccessor other) {}

    private RemoteFixture remoteFixture() {
        SessionRegistry registry = new SessionRegistry();
        RecordingSession pc = new RecordingSession(12, "AA:BB:CC:DD:EE:12", 1, "LAB01-PC12");
        registry.register(pc);
        RemoteSessionManager remote = new RemoteSessionManager(registry);
        RoomAccessService access = mock(RoomAccessService.class);
        when(access.canAccessRoom(2, 1)).thenReturn(true);
        when(access.canAccessRoom(3, 1)).thenReturn(true);
        StompSessionUsers users = new StompSessionUsers();
        users.put("ws-owner", 2);
        users.put("ws-other", 3);
        RemoteInputController ctl = new RemoteInputController(registry, remote, access, users);
        ComputerRepository computers = mock(ComputerRepository.class);
        ctl.setV112(computers);
        remote.addViewer("c1", 12, pc, 2);
        pc.sent.clear();
        return new RemoteFixture(ctl, pc, computers, remote, headers("ws-owner", "c1"), headers("ws-other", "c2"));
    }

    private static SimpMessageHeaderAccessor headers(String sessionId, String clientId) {
        SimpMessageHeaderAccessor h = SimpMessageHeaderAccessor.create(SimpMessageType.MESSAGE);
        h.setSessionId(sessionId);
        Map<String, Object> attrs = new HashMap<>();
        attrs.put(StompAuthInterceptor.CLIENT_ID_ATTR, clientId);
        h.setSessionAttributes(attrs);
        return h;
    }

    private static org.springframework.messaging.Message<byte[]> msg(Object o) {
        return MessageBuilder.withPayload(body(o)).build();
    }

    @Test
    void remoteControls_sameOwnershipCheckAsInput_andInExamSkipsClipboardSet() {
        RemoteFixture f = remoteFixture();
        Computer pc = new Computer();
        pc.setStatus(ComputerStatus.ONLINE);
        when(f.computers().findById(12)).thenReturn(Optional.of(pc));

        // người không mở phiên remote → bỏ
        f.ctl().monitor(12, msg(Map.of("index", 1)), f.other());
        f.ctl().clipboard(12, msg(Map.of("text", "hi")), f.other());
        f.ctl().clipboardGet(12, f.other());
        assertThat(f.pc().sent).isEmpty();

        f.ctl().monitor(12, msg(Map.of("index", 1)), f.owner());
        assertThat(f.pc().last(Opcode.REMOTE_MONITOR).json().get("index").asInt()).isEqualTo(1);
        f.ctl().clipboard(12, msg(Map.of("text", "#include <stdio.h>")), f.owner());
        assertThat(f.pc().last(Opcode.CLIPBOARD_SET).json().get("text").asText()).isEqualTo("#include <stdio.h>");
        f.ctl().clipboardGet(12, f.owner());
        String requestId = f.pc().last(Opcode.CLIPBOARD_GET).json().get("requestId").asText();
        assertThat(requestId).startsWith("c-");
        assertThat(f.remote().takeClipboardRequest(12, requestId)).isTrue();
        assertThat(f.remote().takeClipboardRequest(12, requestId)).isFalse(); // dùng 1 lần

        // máy đang thi → bỏ CLIPBOARD_SET
        pc.setStatus(ComputerStatus.IN_EXAM);
        int before = f.pc().sent.size();
        f.ctl().clipboard(12, msg(Map.of("text", "đáp án")), f.owner());
        assertThat(f.pc().sent).hasSize(before);
        // quá dài → bỏ
        pc.setStatus(ComputerStatus.ONLINE);
        f.ctl().clipboard(12, msg(Map.of("text", "x".repeat(65_537))), f.owner());
        assertThat(f.pc().sent).hasSize(before);
    }

    @Test
    void remoteInfo_forwardedOnlyWithViewer_whitelisted_andClipboardNeedsRequest() throws Exception {
        RemoteFixture f = remoteFixture();
        ComputerStatusPublisher publisher = mock(ComputerStatusPublisher.class);
        RemoteInfoHandler h = new RemoteInfoHandler(f.remote(), publisher);
        String info = "{\"monitors\":[{\"index\":0,\"name\":\"\\\\\\\\.\\\\DISPLAY1\",\"width\":1920,\"height\":1080,\"primary\":true,"
                + "\"secret\":\"x\"},{\"index\":99}],\"current\":0,\"extra\":1}";
        h.handle(f.pc(), new Packet(Opcode.REMOTE_INFO, info.getBytes(StandardCharsets.UTF_8)));
        @SuppressWarnings("unchecked")
        ArgumentCaptor<Map<String, Object>> ev = ArgumentCaptor.forClass(Map.class);
        verify(publisher).send(eq("/topic/remote/12/info"), eq(1), ev.capture());
        assertThat(ev.getValue()).containsEntry("type", "MONITORS").containsEntry("current", 0).doesNotContainKey("extra");
        @SuppressWarnings("unchecked")
        List<Map<String, Object>> mons = (List<Map<String, Object>>) ev.getValue().get("monitors");
        assertThat(mons).hasSize(1);
        assertThat(mons.get(0)).containsOnlyKeys("index", "name", "width", "height", "primary");

        // CLIPBOARD_DATA không khớp yêu cầu → bỏ
        h.handle(f.pc(), new Packet(Opcode.CLIPBOARD_DATA, "{\"requestId\":\"c-bogus\",\"text\":\"x\"}".getBytes(StandardCharsets.UTF_8)));
        verify(publisher, times(1)).send(any(), any(), any());
        String rid = f.remote().newClipboardRequest(12);
        h.handle(f.pc(), new Packet(Opcode.CLIPBOARD_DATA, ("{\"requestId\":\"" + rid + "\",\"text\":\"Lỗi\",\"truncated\":false}")
                .getBytes(StandardCharsets.UTF_8)));
        verify(publisher, times(2)).send(eq("/topic/remote/12/info"), eq(1), ev.capture());
        assertThat(ev.getValue()).containsEntry("type", "CLIPBOARD").containsEntry("text", "Lỗi").containsEntry("truncated", false);

        // không còn người xem → không chuyển tiếp
        f.remote().removeViewer("c1", 12);
        h.handle(f.pc(), new Packet(Opcode.REMOTE_INFO, info.getBytes(StandardCharsets.UTF_8)));
        verify(publisher, times(2)).send(any(), any(), any());
    }

    @Test
    void remoteViewer_startStop_loggedWithViewer() {
        SessionRegistry registry = new SessionRegistry();
        RecordingSession pc = new RecordingSession(12, "AA:BB:CC:DD:EE:12", 1, "LAB01-PC12");
        registry.register(pc);
        RemoteSessionManager remote = new RemoteSessionManager(registry);
        remote.setV112(activity);
        remote.addViewer("c1", 12, pc, 2);
        remote.addViewer("c1", 12, pc, 2); // lặp lại → không ghi thêm
        remote.removeViewer("c1", 12);
        verify(activity, times(1)).recordViewer(12, 1, ActivityType.REMOTE_START, 2);
        verify(activity, times(1)).recordViewer(12, 1, ActivityType.REMOTE_STOP, 2);
    }

    // ------------------------------------------------------------------ ActivityLog (ghi theo lô)

    @Test
    void activityLog_batchesWrites_resolvesSessionAndViewer() {
        ActivityEventRepository events = mock(ActivityEventRepository.class);
        AppUsageRepository apps = mock(AppUsageRepository.class);
        ClassSessionRepository sessions = mock(ClassSessionRepository.class);
        ComputerRepository computers = mock(ComputerRepository.class);
        UserRepository users = mock(UserRepository.class);
        ActivityLog log = new ActivityLog(events, apps, sessions, computers, users);
        ClassSession cs = mock(ClassSession.class);
        when(cs.getId()).thenReturn(40);
        when(sessions.findFirstByRoomIdAndEndedAtIsNull(1)).thenReturn(Optional.of(cs));
        User u = new User();
        u.setUsername("teacher");
        u.setFullName("Nguyễn Thị Giảng Viên");
        when(users.findById(7)).thenReturn(Optional.of(u));

        RecordingSession s = new RecordingSession(12, "AA:BB:CC:DD:EE:12", 1, "PC12");
        log.record(s, ActivityType.LOCK, ActivitySeverity.INFO, "  " + "x".repeat(400));
        log.recordViewer(12, 1, ActivityType.REMOTE_START, 7);
        log.appUsage(new AppUsage(12, 1, 40, "Code.exe", null, T0, T0.plusSeconds(9), 9));
        verifyNoInteractions(events, apps); // chưa ghi gì khi gọi record (không chặn)
        assertThat(log.pending()).isEqualTo(3);

        log.flush();
        @SuppressWarnings("unchecked")
        ArgumentCaptor<List<ActivityEvent>> saved = ArgumentCaptor.forClass(List.class);
        verify(events).saveAll(saved.capture());
        assertThat(saved.getValue()).hasSize(2);
        assertThat(saved.getValue().get(0).getDetail()).hasSize(300);
        assertThat(saved.getValue().get(0).getSessionId()).isEqualTo(40);
        assertThat(saved.getValue().get(1).getDetail()).isEqualTo("Nguyễn Thị Giảng Viên");
        verify(apps).saveAll(argThat(l -> ((List<?>) l).size() == 1));
        verify(sessions, times(1)).findFirstByRoomIdAndEndedAtIsNull(1); // bộ đệm theo phòng
        assertThat(log.pending()).isZero();

        log.sessionChanged(1, null); // buổi kết thúc → không tra DB nữa
        log.record(12, 1, ActivityType.UNLOCK, ActivitySeverity.INFO, null, null);
        log.flush();
        verify(events, times(2)).saveAll(saved.capture());
        assertThat(saved.getValue().get(0).getSessionId()).isNull();
    }
}
