package vn.edu.vku.labmaster.service;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Service;
import vn.edu.vku.labmaster.entity.Computer;
import vn.edu.vku.labmaster.entity.ComputerStatus;
import vn.edu.vku.labmaster.entity.Exam;
import vn.edu.vku.labmaster.entity.ExamStatus;
import vn.edu.vku.labmaster.repository.ComputerRepository;
import vn.edu.vku.labmaster.tcp.ClientSession;
import vn.edu.vku.labmaster.tcp.Opcode;
import vn.edu.vku.labmaster.websocket.ComputerStatusPublisher;

import java.util.Map;
import java.util.Optional;

/**
 * Khôi phục trạng thái cho máy vừa handshake (docs/01 Mục 4). PHẢI được gọi trong lock của phòng.
 * Thứ tự: thi ACTIVE → thi ENDING → khóa/ONLINE; sau đó luôn: bài giảng, remote (v1.6: kèm nhãn showcase), lưới,
 * v1.6: chính sách chặn ứng dụng của phòng (APP_POLICY) và điểm danh buổi học đang mở.
 */
@Service
public class StateRestorer {

    private static final Logger log = LoggerFactory.getLogger(StateRestorer.class);

    private final ComputerRepository computers;
    private final ExamService examService;
    private final BroadcastService broadcast;
    private final RemoteSessionManager remote;
    private final ComputerStatusPublisher publisher;
    private final ThumbnailService thumbnails;
    private final ShowcaseState showcase;
    private final AppPolicyService appPolicies;
    private final ClassSessionService classSessions;
    private LockTimers lockTimers;
    private PowerTracker power;
    private ParticipantService participants;
    private WorkspaceService workspaces;
    private HandService hands;
    private RemoteQualityController quality;

    /** v1.18 (setter): gửi lại REMOTE_QUALITY ngay sau START_REMOTE khi máy còn người xem kết nối lại. */
    @org.springframework.beans.factory.annotation.Autowired
    public void setV118(RemoteQualityController quality) {
        this.quality = quality;
    }

    /** v1.11 (setter): HAND_STATE SYNC khi máy kết nối lại / chuyển phòng. */
    @org.springframework.beans.factory.annotation.Autowired
    public void setV111(HandService hands) {
        this.hands = hands;
    }

    /** v1.10 (setter): bài tập thực hành đang chạy của phòng → gửi lại WORKSPACE_START. */
    @org.springframework.beans.factory.annotation.Autowired
    public void setV110(WorkspaceService workspaces) {
        this.workspaces = workspaces;
    }

    /** v1.8 (setter): STUDENT_STATUS khi máy kết nối xong / chuyển phòng. */
    @org.springframework.beans.factory.annotation.Autowired
    public void setV18(ParticipantService participants) {
        this.participants = participants;
    }

    /** v1.7 (setter): khóa có thời hạn còn lại + quên lệnh nguồn đã tới hạn khi máy kết nối lại. */
    @org.springframework.beans.factory.annotation.Autowired
    public void setV17(LockTimers lockTimers, PowerTracker power) {
        this.lockTimers = lockTimers;
        this.power = power;
    }

    public StateRestorer(ComputerRepository computers, ExamService examService, BroadcastService broadcast,
                         RemoteSessionManager remote, ComputerStatusPublisher publisher, ThumbnailService thumbnails,
                         ShowcaseState showcase, AppPolicyService appPolicies, ClassSessionService classSessions) {
        this.showcase = showcase;
        this.appPolicies = appPolicies;
        this.classSessions = classSessions;
        this.computers = computers;
        this.examService = examService;
        this.broadcast = broadcast;
        this.remote = remote;
        this.publisher = publisher;
        this.thumbnails = thumbnails;
    }

    public void restore(ClientSession session) {
        Computer c = computers.findById(session.computerId()).orElseThrow();
        ComputerStatus status = null;
        // v1.7: lệnh khởi động lại / tắt máy đã tới hạn mà máy kết nối lại → máy đã khởi động lại, quên lệnh cũ
        if (power != null) power.get(c.getId()).filter(p -> !java.time.Instant.now().isBefore(p.executeAt()))
                .ifPresent(p -> power.remove(c.getId()));

        Optional<Exam> running = examService.runningExam(c.getRoomId());
        if (running.isPresent() && !examService.hasSubmitted(running.get().getId(), c.getId())) {
            Exam e = running.get();
            if (e.getStatus() == ExamStatus.ACTIVE) {
                examService.recordReconnect(e, c); // v1.8.9: báo giảng viên máy đã rời bài bao lâu
                int remaining = examService.remainingSeconds(e);
                session.sendJson(Opcode.START_EXAM, examService.startPayload(e, c.getId()));
                log.info("Khôi phục: gửi lại START_EXAM ca #{} cho {} (còn {}s)", e.getId(), c.getComputerName(), remaining);
            } else {
                session.sendJson(Opcode.END_EXAM, ExamPayloads.examIdOnly(e.getId()));
                log.info("Khôi phục: ca #{} đang ENDING → gửi END_EXAM cho {}", e.getId(), c.getComputerName());
            }
            status = ComputerStatus.IN_EXAM;
        }

        if (status == null) {
            if (c.isLockRequested()) {
                // v1.7: khóa có thời hạn → gửi kèm số giây còn lại để màn hình khóa đếm ngược đúng
                Integer remaining = lockTimers == null ? null : lockTimers.remainingSeconds(c.getId());
                Map<String, Object> lp = CommandService.lockPayload(c.getLockMessage(), null, remaining);
                if (lp.isEmpty()) session.send(Opcode.LOCK_MACHINE);
                else session.sendJson(Opcode.LOCK_MACHINE, lp);
                status = ComputerStatus.LOCKED;
                log.info("Khôi phục: {} có lock_requested → gửi LOCK_MACHINE", c.getComputerName());
            } else {
                status = ComputerStatus.ONLINE;
            }
        }

        if (broadcast.isActiveFor(c.getRoomId(), c.getId())) {
            session.sendJson(Opcode.BROADCAST_START, broadcast.startPayload());
            log.info("Khôi phục: phòng {} đang phát bài giảng → gửi BROADCAST_START cho {}", c.getRoomId(), c.getComputerName());
        }
        // v1.6: máy nguồn của buổi chiếu màn hình sinh viên → START_REMOTE {"showcase":true} (1 gói, idempotent với Agent)
        boolean isSource = showcase.isSource(c.getId());
        if (remote.hasViewers(c.getId()) || isSource) {
            showcase.sendStartRemote(session, c.getId());
            if (quality != null && remote.hasViewers(c.getId())) quality.onStartRemote(session); // v1.18
            log.info("Khôi phục: {} {} → gửi START_REMOTE{}", c.getComputerName(),
                    isSource ? "đang được chiếu cho cả lớp" : "còn người xem remote", isSource ? " {showcase:true}" : "");
        }
        // lưới giám sát (v1.2); v1.7: tham số theo số máy của phòng, đổi bậc → gửi lại cả phòng
        thumbnails.onComputerOnline(session);
        // v1.6: chế độ tập trung – phòng đã từng cấu hình → gửi lại (cả OFF: Agent bỏ chính sách cũ nếu đổi khi đang offline)
        appPolicies.sendOnRestore(session, c.getRoomId());
        // v1.6: điểm danh (đóng interval cũ của máy, mở interval trong buổi đang mở của phòng)
        if (!session.isClosed()) classSessions.onComputerOnline(c);
        // v1.8: trạng thái người dùng của máy trong buổi đang mở (session null nếu phòng không có buổi)
        if (participants != null && !session.isClosed()) participants.sendStatus(session);
        // v1.10: bài tập thực hành RUNNING → WORKSPACE_START; COLLECTING & máy chưa nộp → START {collecting:true}
        if (workspaces != null && !session.isClosed()) workspaces.restoreFor(session, c);
        // v1.11: trạng thái giơ tay + thứ tự hàng chờ (Agent khôi phục huy hiệu)
        if (hands != null && !session.isClosed()) hands.syncOnRestore(session);

        // Gửi thất bại (socket đã đóng) → không đổi status: luồng đọc sẽ dọn phiên và ghi OFFLINE.
        if (!session.isClosed()) {
            computers.setStatus(c.getId(), status);
            java.time.LocalDateTime unlockAt = status == ComputerStatus.LOCKED && lockTimers != null ? lockTimers.unlockAtLocal(c.getId()) : null;
            publisher.publishStatus(c, status, c.getRoomId(), unlockAt == null ? null : Map.of("autoUnlockAt", unlockAt));
        }
    }
}
