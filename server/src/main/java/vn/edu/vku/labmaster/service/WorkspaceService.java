package vn.edu.vku.labmaster.service;

import com.fasterxml.jackson.databind.JsonNode;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.web.multipart.MultipartFile;
import vn.edu.vku.labmaster.config.LabmasterProperties;
import vn.edu.vku.labmaster.dto.ApiException;
import vn.edu.vku.labmaster.dto.GradingDtos.GradeBrief;
import vn.edu.vku.labmaster.dto.WorkspaceDtos.*;
import vn.edu.vku.labmaster.entity.*;
import vn.edu.vku.labmaster.repository.*;
import vn.edu.vku.labmaster.security.AuthUser;
import vn.edu.vku.labmaster.tcp.ClientSession;
import vn.edu.vku.labmaster.tcp.Json;
import vn.edu.vku.labmaster.tcp.Opcode;
import vn.edu.vku.labmaster.tcp.SessionRegistry;
import vn.edu.vku.labmaster.websocket.ComputerStatusPublisher;

import java.io.*;
import java.net.URLDecoder;
import java.nio.charset.StandardCharsets;
import java.nio.file.*;
import java.time.Duration;
import java.time.LocalDateTime;
import java.time.format.DateTimeFormatter;
import java.time.temporal.ChronoUnit;
import java.util.*;
import java.util.function.Supplier;
import java.util.stream.Collectors;
import java.util.stream.Stream;
import java.util.zip.Deflater;
import java.util.zip.ZipEntry;
import java.util.zip.ZipOutputStream;

/**
 * Bài tập thực hành – phát & thu bài (v1.10, docs/03 Mục 15, docs/05 Mục 10).
 *
 * <ul>
 *   <li>Đổi trạng thái theo phòng chạy trong {@link RoomLocks}; cập nhật DB bằng UPDATE nguyên tử (transaction riêng,
 *   COMMIT trước) rồi mới gửi TCP – như ca thi.</li>
 *   <li>Dòng {@code workspace_submissions} chỉ được ghi trong lock của phòng → không đua khóa unique.</li>
 *   <li>File trên đĩa: {@code <dir>/<id>/starter.zip}, {@code <dir>/<id>/submissions/<computerId>.zip}; ghi file tạm
 *   rồi ATOMIC_MOVE.</li>
 *   <li>Hết giờ KHÔNG tự thu – chỉ giảng viên bấm.</li>
 * </ul>
 */
@Service
public class WorkspaceService {

    private static final Logger log = LoggerFactory.getLogger(WorkspaceService.class);

    static final List<WorkspaceStatus> ACTIVE = List.of(WorkspaceStatus.RUNNING, WorkspaceStatus.COLLECTING);
    static final String STARTER = "starter.zip";
    static final String SUBMISSIONS = "submissions";
    private static final DateTimeFormatter CSV_TIME = DateTimeFormatter.ofPattern("yyyy-MM-dd HH:mm:ss");

    /** File trả cho controller: đường dẫn trên đĩa + tên gợi ý khi tải về. */
    public record FileRef(Path path, String downloadName) {}

    private final WorkspaceRepository workspaces;
    private final WorkspaceSubmissionRepository submissions;
    private final ComputerRepository computers;
    private final ComputerRoomRepository rooms;
    private final ClassSessionRepository classSessions;
    private final SessionParticipantRepository participants;
    private final SessionRegistry registry;
    private final RoomLocks roomLocks;
    private final ComputerStatusPublisher publisher;
    private final AuditService audit;
    private final GradingService grading;
    private final String agentSecret;
    private final Path baseDir;
    private final int httpPort;
    private Supplier<LocalDateTime> clock = () -> LocalDateTime.now().truncatedTo(ChronoUnit.SECONDS);

    public WorkspaceService(WorkspaceRepository workspaces, WorkspaceSubmissionRepository submissions,
                            ComputerRepository computers, ComputerRoomRepository rooms,
                            ClassSessionRepository classSessions, SessionParticipantRepository participants,
                            SessionRegistry registry, RoomLocks roomLocks, ComputerStatusPublisher publisher,
                            AuditService audit, GradingService grading, LabmasterProperties props,
                            @Value("${server.port:8080}") int httpPort) {
        this.workspaces = workspaces;
        this.submissions = submissions;
        this.computers = computers;
        this.rooms = rooms;
        this.classSessions = classSessions;
        this.participants = participants;
        this.registry = registry;
        this.roomLocks = roomLocks;
        this.publisher = publisher;
        this.audit = audit;
        this.grading = grading;
        this.agentSecret = props.agentSecret();
        this.baseDir = Paths.get(props.workspaceDir()).toAbsolutePath().normalize();
        this.httpPort = httpPort;
    }

    private vn.edu.vku.labmaster.repository.UserRepository users;

    /** v1.18 (setter – giữ test cũ): tên đăng nhập người tạo (createdByUsername). Thiếu → null. */
    @org.springframework.beans.factory.annotation.Autowired
    public void setV118(vn.edu.vku.labmaster.repository.UserRepository users) {
        this.users = users;
    }

    private Map<Integer, String> usernames(Collection<Integer> ids) {
        Map<Integer, String> m = new HashMap<>();
        if (users == null) return m;
        Set<Integer> want = ids.stream().filter(Objects::nonNull).collect(Collectors.toSet());
        if (want.isEmpty()) return m;
        users.findAllById(want).forEach(u -> m.put(u.getId(), u.getUsername()));
        return m;
    }

    /** Kiểm thử: đồng hồ giả. */
    void setClock(Supplier<LocalDateTime> clock) {
        this.clock = clock;
    }

    // ================================================================== REST – giảng viên

    /** 15.1 – tạo bài tập từ 1 file .zip HOẶC nhiều file (đường dẫn tương đối) → DRAFT. */
    public CreatedWorkspace create(Integer roomId, String title, Integer durationMinutes, MultipartFile archive,
                                   List<MultipartFile> files, AuthUser user) {
        String t = title == null ? "" : title.trim();
        if (t.isEmpty() || t.length() > 100) throw ApiException.badRequest("title phải có 1–100 ký tự");
        if (durationMinutes == null || durationMinutes < 1 || durationMinutes > 600) {
            throw ApiException.badRequest("durationMinutes phải trong khoảng 1–600");
        }
        if (roomId == null || !rooms.existsById(roomId)) throw ApiException.badRequest("Phòng máy " + roomId + " không tồn tại");
        boolean hasArchive = archive != null && !archive.isEmpty();
        List<MultipartFile> parts = files == null ? List.of() : files.stream().filter(Objects::nonNull).toList();
        if (hasArchive == !parts.isEmpty()) {
            throw ApiException.badRequest("Gửi đúng MỘT trong hai: 'archive' (1 file .zip) hoặc 'files' (các file của thư mục)");
        }
        String folder = WorkspaceArchives.folderName(t);
        Path tmp = null;
        try {
            Path tmpDir = Files.createDirectories(baseDir.resolve("tmp"));
            tmp = Files.createTempFile(tmpDir, "starter-", ".zip");
            String fileName;
            if (hasArchive) {
                if (archive.getSize() > WorkspaceArchives.MAX_UPLOAD_BYTES) throw tooLarge();
                try (InputStream in = archive.getInputStream()) {
                    WorkspaceArchives.copyLimited(in, tmp, WorkspaceArchives.MAX_UPLOAD_BYTES);
                } catch (WorkspaceArchives.TooLargeException e) {
                    throw tooLarge();
                }
                fileName = originalName(archive.getOriginalFilename(), folder + ".zip");
            } else {
                if (parts.size() > WorkspaceArchives.MAX_FILES) {
                    throw ApiException.badRequest("Tối đa " + WorkspaceArchives.MAX_FILES + " file");
                }
                long total = parts.stream().mapToLong(MultipartFile::getSize).sum();
                if (total > WorkspaceArchives.MAX_UPLOAD_BYTES) throw tooLarge();
                List<WorkspaceArchives.SourceFile> src = parts.stream()
                        .map(p -> new WorkspaceArchives.SourceFile(p.getOriginalFilename(), p::getInputStream)).toList();
                try (OutputStream out = new BufferedOutputStream(Files.newOutputStream(tmp))) {
                    WorkspaceArchives.buildZip(src, out);
                }
                fileName = folder + ".zip";
            }
            WorkspaceArchives.ZipInfo info = WorkspaceArchives.validateZip(tmp);
            if (info.fileCount() == 0) throw ApiException.badRequest("Bài tập không có file nào");

            Workspace w = new Workspace();
            w.setRoomId(roomId);
            w.setTitle(t);
            w.setFolderName(folder);
            w.setDurationMinutes(durationMinutes);
            w.setFileName(fileName);
            w.setFileSize(Files.size(tmp));
            w.setFileCount(info.fileCount());
            w.setFileSha256(WorkspaceArchives.sha256Hex(tmp));
            w.setCreatedBy(user == null ? null : user.id());
            w = workspaces.save(w);
            try {
                Path dir = Files.createDirectories(dirOf(w.getId()));
                moveAtomic(tmp, dir.resolve(STARTER));
            } catch (IOException | RuntimeException e) {
                workspaces.deleteById(w.getId());
                throw e;
            }
            audit.log(user == null ? null : user.id(), null, "WORKSPACE_CREATE", "workspaceId=" + w.getId() + ", roomId="
                    + roomId + ", " + t + ", files=" + info.fileCount() + ", bytes=" + w.getFileSize());
            log.info("Tạo bài tập #{} '{}' phòng {} ({} file, {} byte)", w.getId(), t, roomId, info.fileCount(), w.getFileSize());
            return new CreatedWorkspace(w.getId(), w.getStatus());
        } catch (WorkspaceArchives.InvalidArchiveException e) {
            throw ApiException.badRequest(e.getMessage());
        } catch (IOException e) {
            throw new UncheckedIOException(e);
        } finally {
            deleteQuietly(tmp);
        }
    }

    /** 15.2 – allowedRooms = null → mọi phòng (ADMIN). */
    public List<WorkspaceSummary> list(Integer roomId, Set<Integer> allowedRooms) {
        if (allowedRooms != null && roomId != null && !allowedRooms.contains(roomId)) return List.of();
        List<Workspace> list = roomId != null ? workspaces.findByRoomIdOrderByCreatedAtDescIdDesc(roomId)
                : workspaces.findAllByOrderByCreatedAtDescIdDesc();
        list = list.stream().filter(w -> allowedRooms == null || allowedRooms.contains(w.getRoomId())).toList();
        if (list.isEmpty()) return List.of();
        Map<Integer, List<WorkspaceSubmission>> byWs = submissions.findByWorkspaceIdIn(
                list.stream().map(Workspace::getId).toList()).stream()
                .collect(Collectors.groupingBy(WorkspaceSubmission::getWorkspaceId));
        Map<Integer, Set<Integer>> roomComputers = new HashMap<>();
        Map<Integer, String> names = usernames(list.stream().map(Workspace::getCreatedBy).toList());
        return list.stream().map(w -> {
            Set<Integer> inRoom = roomComputers.computeIfAbsent(w.getRoomId(), r -> computers.findByRoomIdOrderByComputerNameAsc(r)
                    .stream().map(Computer::getId).collect(Collectors.toSet()));
            return summary(w, counts(byWs.getOrDefault(w.getId(), List.of()), inRoom), names.get(w.getCreatedBy()));
        }).toList();
    }

    /** 15.3 – chi tiết + dòng của mỗi máy hiện thuộc phòng và mỗi máy đã có dòng. */
    public WorkspaceDetail detail(Integer id) {
        Workspace w = find(id);
        List<RowDto> rows = rows(w);
        Map<Integer, WorkspaceSubmission> subs = byComputer(w.getId());
        Set<Integer> ids = rows.stream().map(RowDto::computerId).collect(Collectors.toSet());
        Counts counts = counts(subs.values(), ids);
        return new WorkspaceDetail(w.getId(), w.getRoomId(), w.getTitle(), w.getFolderName(), w.getDurationMinutes(),
                w.getStatus(), w.getFileName(), w.getFileSize(), w.getFileCount(), w.getCreatedAt(), w.getStartedAt(),
                w.getDeadlineAt(), w.getCollectRequestedAt(), w.getClosedAt(), w.getCreatedBy(), counts, clock.get(), rows,
                w.getGradingConfig() != null && !w.getGradingConfig().isNull(),
                usernames(Collections.singleton(w.getCreatedBy())).get(w.getCreatedBy()));
    }

    /** 15.4 start – DRAFT → RUNNING, gửi WORKSPACE_START tới mọi máy online của phòng. */
    public DispatchResult start(Integer id, AuthUser user) {
        Workspace w0 = find(id);
        return roomLocks.call(w0.getRoomId(), () -> {
            Workspace w = find(id);
            if (w.getStatus() != WorkspaceStatus.DRAFT) {
                throw ApiException.conflict("INVALID_STATE", "Bài tập đang ở trạng thái " + w.getStatus() + ", chỉ phát được khi ở DRAFT");
            }
            if (workspaces.findFirstByRoomIdAndStatusIn(w.getRoomId(), ACTIVE).isPresent()) {
                throw alreadyActive();
            }
            LocalDateTime now = clock.get();
            int rows;
            try {
                rows = workspaces.markRunning(id, now, now.plusMinutes(w.getDurationMinutes()));
            } catch (DataIntegrityViolationException e) {
                if (ExamService.isConstraint(e, "uq_workspace_active_room")) throw alreadyActive();
                throw e;
            }
            if (rows == 0) throw ApiException.conflict("INVALID_STATE", "Bài tập không còn ở trạng thái DRAFT");
            // Đã COMMIT – giờ mới gửi TCP.
            Workspace running = find(id);
            DispatchResult r = sendStartToRoom(running);
            publishProgress(running, null);
            audit.log(uid(user), null, "WORKSPACE_START", "workspaceId=" + id + ", roomId=" + running.getRoomId()
                    + ", dispatched=" + r.dispatched() + ", skippedOffline=" + r.skippedOffline().size());
            log.info("Phát bài tập #{} '{}' phòng {}: {} máy nhận, {} máy offline", id, running.getTitle(),
                    running.getRoomId(), r.dispatched(), r.skippedOffline().size());
            return r;
        });
    }

    /** 15.4 extend – cộng thêm phút, gửi lại WORKSPACE_START (Agent chỉ cập nhật đồng hồ). */
    public WorkspaceDetail extend(Integer id, Integer minutes, AuthUser user) {
        if (minutes == null || minutes < 1 || minutes > 240) throw ApiException.badRequest("minutes phải trong khoảng 1–240");
        Workspace w0 = find(id);
        return roomLocks.call(w0.getRoomId(), () -> {
            Workspace w = find(id);
            requireActive(w);
            int duration = w.getDurationMinutes() + minutes;
            if (duration > 600) throw ApiException.badRequest("Tổng thời gian làm bài vượt 600 phút");
            LocalDateTime base = w.getDeadlineAt() == null ? clock.get() : w.getDeadlineAt();
            LocalDateTime deadline = base.plusMinutes(minutes);
            if (workspaces.extend(id, deadline, duration) == 0) throw notActive();
            Workspace cur = find(id);
            DispatchResult r = sendStartToRoom(cur);
            publishProgress(cur, null);
            audit.log(uid(user), null, "WORKSPACE_EXTEND", "workspaceId=" + id + ", roomId=" + cur.getRoomId()
                    + ", minutes=" + minutes + ", deadlineAt=" + deadline + ", dispatched=" + r.dispatched());
            log.info("Gia hạn bài tập #{} thêm {} phút → hạn {}", id, minutes, deadline);
            return detail(id);
        });
    }

    /**
     * 15.4 collect – RUNNING/COLLECTING → COLLECTING; gửi WORKSPACE_COLLECT tới máy online chưa nộp, hoặc chỉ các máy
     * trong {@code computerIds} (kể cả đã nộp). Máy online chưa từng nhận đề (không có dòng) → gửi WORKSPACE_START
     * {@code collecting:true} (Agent chuẩn bị thư mục rồi nộp ngay).
     */
    public DispatchResult collect(Integer id, List<Integer> computerIds, AuthUser user) {
        Workspace w0 = find(id);
        Set<Integer> only = computerIds == null || computerIds.isEmpty() ? null : new LinkedHashSet<>(computerIds);
        return roomLocks.call(w0.getRoomId(), () -> {
            Workspace w = find(id);
            requireActive(w);
            if (workspaces.markCollecting(id, clock.get()) == 0) throw notActive();
            Workspace cur = find(id);
            Map<Integer, WorkspaceSubmission> rows = byComputer(id);
            byte[] collect = Json.bytes(idOnly(id));
            int dispatched = 0;
            List<Integer> skipped = new ArrayList<>();
            Set<Integer> seen = new HashSet<>();
            for (Computer c : computers.findByRoomIdOrderByComputerNameAsc(cur.getRoomId())) {
                seen.add(c.getId());
                WorkspaceSubmission row = rows.get(c.getId());
                if (only == null ? row != null && row.getState() == WorkspaceSubmissionState.SUBMITTED : !only.contains(c.getId())) {
                    continue;
                }
                ClientSession s = registry.get(c.getId());
                boolean ok;
                if (s == null) {
                    ok = false;
                } else if (row == null) {
                    ok = s.sendJson(Opcode.WORKSPACE_START, startPayload(cur, c.getId(), true));
                    if (ok) markSent(cur, c.getId(), c.getComputerName(), rows);
                } else {
                    ok = s.send(Opcode.WORKSPACE_COLLECT, collect);
                }
                if (ok) dispatched++;
                else skipped.add(c.getId());
            }
            // Máy được chỉ định nhưng không còn thuộc phòng → không thu được (Agent chỉ nộp được khi ở đúng phòng)
            if (only != null) only.stream().filter(x -> !seen.contains(x)).forEach(skipped::add);
            publishProgress(cur, null);
            audit.log(uid(user), null, "WORKSPACE_COLLECT", "workspaceId=" + id + ", roomId=" + cur.getRoomId()
                    + ", dispatched=" + dispatched + ", skippedOffline=" + skipped.size()
                    + (only == null ? "" : ", computerIds=" + only));
            log.info("Thu bài tập #{}: gửi {} máy, {} máy bỏ qua", id, dispatched, skipped.size());
            return new DispatchResult(dispatched, skipped);
        });
    }

    /** 15.4 close – RUNNING/COLLECTING → CLOSED, gửi WORKSPACE_END tới mọi máy online của phòng. */
    public WorkspaceDetail close(Integer id, AuthUser user) {
        Workspace w0 = find(id);
        return roomLocks.call(w0.getRoomId(), () -> {
            if (workspaces.markClosed(id, clock.get()) == 0) throw notActive();
            Workspace cur = find(id);
            byte[] end = Json.bytes(idOnly(id));
            int sent = 0;
            for (ClientSession s : registry.inRoom(cur.getRoomId())) {
                if (s.send(Opcode.WORKSPACE_END, end)) sent++;
            }
            publishProgress(cur, null);
            audit.log(uid(user), null, "WORKSPACE_CLOSE", "workspaceId=" + id + ", roomId=" + cur.getRoomId() + ", sent=" + sent);
            log.info("Kết thúc bài tập #{}: gửi WORKSPACE_END {} máy", id, sent);
            return detail(id);
        });
    }

    /** 15.4 delete – chỉ DRAFT / CLOSED; xóa dòng + thư mục file. */
    public void delete(Integer id, AuthUser user) {
        Workspace w0 = find(id);
        roomLocks.run(w0.getRoomId(), () -> {
            Workspace w = find(id);
            if (ACTIVE.contains(w.getStatus())) {
                throw ApiException.conflict("INVALID_STATE", "Bài tập đang " + w.getStatus() + " – hãy Kết thúc trước khi xóa");
            }
            workspaces.deleteById(id); // workspace_submissions: ON DELETE CASCADE
            deleteTree(dirOf(id));
            Map<String, Object> ev = new LinkedHashMap<>();
            ev.put("workspaceId", id);
            ev.put("status", "DELETED");
            ev.put("deadlineAt", null);
            ev.put("serverNow", clock.get());
            ev.put("row", null);
            publisher.send(topic(id), w.getRoomId(), ev);
            audit.log(uid(user), null, "WORKSPACE_DELETE", "workspaceId=" + id + ", roomId=" + w.getRoomId() + ", " + w.getTitle());
        });
    }

    /** 15.5 – file đề. */
    public FileRef starterFile(Integer id) {
        Workspace w = find(id);
        Path p = dirOf(id).resolve(STARTER);
        if (!Files.isRegularFile(p)) throw ApiException.notFound("Không tìm thấy file đề của bài tập #" + id);
        return new FileRef(p, w.getFileName());
    }

    /** 15.5 – bài nộp của 1 máy, tên [MaSV]_[HoTen]_[TenBai].zip. */
    public FileRef submissionFile(Integer id, Integer computerId) {
        Workspace w = find(id);
        WorkspaceSubmission s = submissions.findByWorkspaceIdAndComputerId(id, computerId).orElse(null);
        Path p = submissionPath(id, computerId);
        if (s == null || s.getSubmittedAt() == null || !Files.isRegularFile(p)) {
            throw ApiException.notFound("Máy #" + computerId + " chưa nộp bài tập #" + id);
        }
        String pc = computers.findById(computerId).map(Computer::getComputerName).orElse("PC" + computerId);
        return new FileRef(p, WorkspaceArchives.submissionFileName(s.getStudentCode(), s.getStudentName(), w.getTitle(), pc));
    }

    /** Tên file zip tổng hợp gợi ý khi tải về. */
    public String bundleName(Integer id) {
        Workspace w = find(id);
        String t = WorkspaceArchives.namePart(w.getTitle());
        return (t.isEmpty() ? "BaiTap" : t) + "_BaiNop.zip";
    }

    /** 15.5 – zip chứa mọi bài đã nộp (trùng tên thêm _TênMáy) + DanhSach.csv (UTF-8 BOM). */
    public void writeSubmissionsBundle(Integer id, OutputStream out) throws IOException {
        Workspace w = find(id);
        List<RowDto> rows = rows(w);
        List<RowDto> withFile = rows.stream()
                .filter(r -> r.fileName() != null && Files.isRegularFile(submissionPath(id, r.computerId()))).toList();
        List<String> names = WorkspaceArchives.uniqueNames(withFile.stream()
                .map(r -> new String[]{r.fileName(), r.computerName()}).toList());
        ZipOutputStream zout = new ZipOutputStream(out, StandardCharsets.UTF_8);
        zout.setLevel(Deflater.BEST_SPEED); // bên trong đã là zip – nén lại gần như không được gì
        for (int i = 0; i < withFile.size(); i++) {
            zout.putNextEntry(new ZipEntry(names.get(i)));
            Files.copy(submissionPath(id, withFile.get(i).computerId()), zout);
            zout.closeEntry();
        }
        zout.putNextEntry(new ZipEntry("DanhSach.csv"));
        zout.write(csv(rows));
        zout.closeEntry();
        zout.finish();
        zout.flush();
    }

    static byte[] csv(List<RowDto> rows) {
        StringBuilder sb = new StringBuilder("﻿");
        sb.append("Máy,Mã,Họ tên,Trạng thái,Nộp lúc,Trễ (phút),Số file,Dung lượng,Điểm máy chấm,Điểm cuối,Số test đạt\r\n");
        for (RowDto r : rows) {
            sb.append(String.join(",",
                    WorkspaceArchives.csvCell(r.computerName()),
                    WorkspaceArchives.csvCell(r.studentCode()),
                    WorkspaceArchives.csvCell(r.studentName()),
                    WorkspaceArchives.csvCell(r.state() == null ? "" : r.state().name()),
                    WorkspaceArchives.csvCell(r.submittedAt() == null ? null : CSV_TIME.format(r.submittedAt())),
                    WorkspaceArchives.csvCell(WorkspaceArchives.lateMinutes(r.lateSeconds())),
                    WorkspaceArchives.csvCell(r.fileCount()),
                    WorkspaceArchives.csvCell(r.fileSize()),
                    WorkspaceArchives.csvCell(r.grade() == null || r.grade().score() == null ? null
                            : r.grade().score().toPlainString()),
                    WorkspaceArchives.csvCell(r.grade() == null || r.grade().finalScore() == null ? null
                            : r.grade().finalScore().toPlainString()),
                    WorkspaceArchives.csvCell(r.grade() == null || r.grade().passed() == null || r.grade().total() == null
                            ? null : r.grade().passed() + "/" + r.grade().total()))).append("\r\n");
        }
        return sb.toString().getBytes(StandardCharsets.UTF_8);
    }

    // ================================================================== REST – Agent (15.6, không JWT)

    /** GET starter: token đúng, bài RUNNING/COLLECTING, máy đang thuộc phòng. Lần tải đầu ghi downloaded_at. */
    public FileRef agentStarter(Integer id, Integer computerId, String token) {
        Workspace w = agentCheck(id, computerId, token);
        Path p = dirOf(id).resolve(STARTER);
        if (!Files.isRegularFile(p)) throw ApiException.notFound("Không tìm thấy file đề của bài tập #" + id);
        roomLocks.run(w.getRoomId(), () -> {
            WorkspaceSubmission row = submissions.findByWorkspaceIdAndComputerId(id, computerId)
                    .orElseGet(() -> new WorkspaceSubmission(id, computerId));
            if (row.getDownloadedAt() == null) {
                row.setDownloadedAt(clock.get());
                row = submissions.save(row);
                publishProgress(w, rowDto(w, computerId, computerName(computerId), row));
            }
        });
        return new FileRef(p, w.getFileName());
    }

    /**
     * POST submission: đọc luồng (≤ 50 MB, quá → 413), kiểm zip, ghi đè {@code <id>/submissions/<computerId>.zip}.
     * Mã / họ tên: header → người đang ở máy trong buổi (ADMITTED, chưa rời) → UNKNOWN / tên máy.
     */
    public SubmitResult agentSubmit(Integer id, Integer computerId, String token, InputStream body, long contentLength,
                                    String codeHeader, String nameHeader) {
        Workspace w = agentCheck(id, computerId, token);
        if (contentLength > WorkspaceArchives.MAX_UPLOAD_BYTES) throw tooLarge();
        Path tmp = null;
        try {
            Path dir = Files.createDirectories(dirOf(id).resolve(SUBMISSIONS));
            tmp = Files.createTempFile(dir, "." + computerId + "-", ".tmp");
            try {
                WorkspaceArchives.copyLimited(body, tmp, WorkspaceArchives.MAX_UPLOAD_BYTES);
            } catch (WorkspaceArchives.TooLargeException e) {
                throw tooLarge();
            }
            WorkspaceArchives.ZipInfo info;
            try {
                info = WorkspaceArchives.validateZip(tmp);
            } catch (WorkspaceArchives.InvalidArchiveException e) {
                throw ApiException.badRequest(e.getMessage());
            }
            long size = Files.size(tmp);
            String sha = WorkspaceArchives.sha256Hex(tmp);
            Path src = tmp;
            SubmitResult result = roomLocks.call(w.getRoomId(), () -> {
                Workspace cur = find(id);
                if (!ACTIVE.contains(cur.getStatus())) {
                    throw ApiException.conflict("INVALID_STATE", "Bài tập đang " + cur.getStatus() + " – không nhận bài nộp");
                }
                try {
                    moveAtomic(src, submissionPath(id, computerId));
                } catch (IOException e) {
                    throw new UncheckedIOException(e);
                }
                LocalDateTime now = clock.get();
                Integer late = cur.getDeadlineAt() == null ? null
                        : (int) Duration.between(cur.getDeadlineAt(), now).getSeconds();
                String pc = computerName(computerId);
                String[] who = resolveStudent(cur.getRoomId(), computerId, codeHeader, nameHeader, pc);
                WorkspaceSubmission row = submissions.findByWorkspaceIdAndComputerId(id, computerId)
                        .orElseGet(() -> new WorkspaceSubmission(id, computerId));
                row.setState(WorkspaceSubmissionState.SUBMITTED);
                row.setDetail(null);
                row.setStudentCode(who[0]);
                row.setStudentName(who[1]);
                row.setSubmittedAt(now);
                row.setLateSeconds(late);
                row.setFileSize(size);
                row.setFileCount(info.fileCount());
                row.setFileSha256(sha);
                row = submissions.save(row);
                publishProgress(cur, rowDto(cur, computerId, pc, row));
                log.info("Bài tập #{}: {} nộp bài ({} file, {} byte, trễ {}s) – {} {}", id, pc, info.fileCount(), size,
                        late, who[0], who[1]);
                return new SubmitResult("ACCEPTED", late);
            });
            // v1.16: bài tập có cấu hình chấm → xếp hàng chấm (ngoài lock phòng; lỗi không làm hỏng việc nộp bài)
            try {
                grading.onSubmissionSaved(id, computerId);
            } catch (RuntimeException e) {
                log.warn("Không xếp hàng chấm được bài tập #{} máy #{}: {}", id, computerId, e.toString());
            }
            return result;
        } catch (IOException e) {
            throw new UncheckedIOException(e);
        } finally {
            deleteQuietly(tmp);
        }
    }

    /** {code, name}: header không trống → dùng; trống → người đang ở máy trong buổi; vẫn không có → UNKNOWN / tên máy. */
    String[] resolveStudent(Integer roomId, Integer computerId, String codeHeader, String nameHeader, String computerName) {
        String code = clip(decodeHeader(codeHeader), 20);
        String name = clip(decodeHeader(nameHeader), 100);
        if (code == null || name == null) {
            Optional<SessionParticipant> p = classSessions.findFirstByRoomIdAndEndedAtIsNull(roomId)
                    .flatMap(s -> participants.findBySessionIdAndComputerIdAndLeftAtIsNull(s.getId(), computerId).stream()
                            .filter(x -> SessionParticipant.ADMITTED.equals(x.getStatus())).findFirst());
            if (p.isPresent()) {
                if (code == null) code = clip(p.get().getStudentCode(), 20);
                if (name == null) name = clip(p.get().getFullName(), 100);
            }
        }
        if (code == null) code = WorkspaceArchives.UNKNOWN;
        if (name == null) name = clip(computerName, 100);
        return new String[]{code, name};
    }

    /** Header mã hóa URL (UTF-8); trống → null. Sai mã hóa → dùng nguyên văn. */
    static String decodeHeader(String v) {
        if (v == null) return null;
        String s;
        try {
            s = URLDecoder.decode(v, StandardCharsets.UTF_8);
        } catch (IllegalArgumentException e) {
            s = v;
        }
        s = s.strip();
        return s.isEmpty() ? null : s;
    }

    private Workspace agentCheck(Integer id, Integer computerId, String token) {
        if (id == null || computerId == null || !WorkspaceArchives.tokenMatches(agentSecret, id, computerId, token)) {
            throw ApiException.forbidden("Token không hợp lệ");
        }
        Workspace w = find(id);
        if (!ACTIVE.contains(w.getStatus())) {
            throw ApiException.conflict("INVALID_STATE", "Bài tập đang " + w.getStatus());
        }
        Computer c = computers.findById(computerId).orElse(null);
        if (c == null || !Objects.equals(c.getRoomId(), w.getRoomId())) {
            throw ApiException.forbidden("Máy không thuộc phòng của bài tập");
        }
        return w;
    }

    // ================================================================== TCP + kết nối lại

    /** WORKSPACE_STATUS (0x0092): chỉ nhận khi workspaceId là bài đang chạy của đúng phòng máy gửi. */
    public void onStatus(ClientSession session, JsonNode body) {
        int wsId = body.path("workspaceId").asInt(-1);
        WorkspaceSubmissionState state;
        try {
            state = WorkspaceSubmissionState.valueOf(body.path("state").asText(""));
        } catch (IllegalArgumentException e) {
            state = null;
        }
        if (state == null || state == WorkspaceSubmissionState.SENT) {
            log.warn("WORKSPACE_STATUS state không hợp lệ '{}' từ {} – bỏ qua", body.path("state").asText(), session.describe());
            return;
        }
        String detail = body.hasNonNull("detail") ? clip(body.get("detail").asText().strip(), 200) : null;
        WorkspaceSubmissionState st = state;
        roomLocks.run(session.roomId(), () -> {
            Workspace w = workspaces.findById(wsId).orElse(null);
            if (w == null || !ACTIVE.contains(w.getStatus()) || !Objects.equals(w.getRoomId(), session.roomId())) {
                log.warn("WORKSPACE_STATUS cho bài #{} không đang chạy ở phòng của {} – bỏ qua", wsId, session.describe());
                return;
            }
            WorkspaceSubmission row = submissions.findByWorkspaceIdAndComputerId(wsId, session.computerId())
                    .orElseGet(() -> new WorkspaceSubmission(wsId, session.computerId()));
            if (!applyStatus(row, st, detail)) return;
            row = submissions.save(row);
            publishProgress(w, rowDto(w, session.computerId(), session.computerName(), row));
            log.info("Bài tập #{}: {} báo {}{}", wsId, session.describe(), st, detail == null ? "" : " (" + detail + ")");
        });
    }

    /**
     * Áp trạng thái Agent báo lên dòng. SUBMITTED chỉ do endpoint nộp bài đặt (cần có file) – Agent báo SUBMITTED chỉ
     * là xác nhận. READY / DOWNLOAD_FAILED không hạ dòng đã SUBMITTED (gia hạn gửi lại START cho máy đã nộp).
     * @return true nếu dòng thay đổi
     */
    static boolean applyStatus(WorkspaceSubmission row, WorkspaceSubmissionState st, String detail) {
        WorkspaceSubmissionState cur = row.getId() == null ? null : row.getState();
        switch (st) {
            case READY, DOWNLOAD_FAILED -> {
                if (cur == WorkspaceSubmissionState.SUBMITTED || cur == WorkspaceSubmissionState.SUBMIT_FAILED) {
                    if (st == WorkspaceSubmissionState.READY) return false;
                    if (cur == WorkspaceSubmissionState.SUBMITTED) return false;
                }
                if (cur == st && Objects.equals(row.getDetail(), st == WorkspaceSubmissionState.READY ? null : detail)) return false;
                row.setState(st);
                row.setDetail(st == WorkspaceSubmissionState.READY ? null : detail);
                return true;
            }
            case SUBMIT_FAILED -> {
                row.setState(st);
                row.setDetail(detail);
                return true;
            }
            default -> { // SUBMITTED
                return false;
            }
        }
    }

    /**
     * StateRestorer (máy kết nối lại / đổi phòng) – gọi trong lock của phòng: bài RUNNING → WORKSPACE_START;
     * COLLECTING mà máy chưa SUBMITTED → WORKSPACE_START {@code collecting:true}.
     */
    public void restoreFor(ClientSession session, Computer c) {
        Workspace w = workspaces.findFirstByRoomIdAndStatusIn(c.getRoomId(), ACTIVE).orElse(null);
        if (w == null) return;
        Map<Integer, WorkspaceSubmission> rows = new HashMap<>();
        submissions.findByWorkspaceIdAndComputerId(w.getId(), c.getId()).ifPresent(r -> rows.put(c.getId(), r));
        WorkspaceSubmission row = rows.get(c.getId());
        boolean collecting = false;
        if (w.getStatus() == WorkspaceStatus.COLLECTING) {
            if (row != null && row.getState() == WorkspaceSubmissionState.SUBMITTED) return;
            collecting = true;
        }
        if (session.sendJson(Opcode.WORKSPACE_START, startPayload(w, c.getId(), collecting))) {
            markSent(w, c.getId(), c.getComputerName(), rows);
            log.info("Khôi phục: bài tập #{} {} → gửi WORKSPACE_START{} cho {}", w.getId(), w.getStatus(),
                    collecting ? " {collecting:true}" : "", c.getComputerName());
        }
    }

    /** Máy chuyển khỏi phòng có bài đang chạy → WORKSPACE_END (Agent đóng đồng hồ, thư mục giữ nguyên). */
    public void onComputerLeftRoom(ClientSession session, Integer fromRoom) {
        workspaces.findFirstByRoomIdAndStatusIn(fromRoom, ACTIVE)
                .ifPresent(w -> session.sendJson(Opcode.WORKSPACE_END, idOnly(w.getId())));
    }

    /** Payload WORKSPACE_START (docs/01 0x0090). */
    public Map<String, Object> startPayload(Workspace w, int computerId, boolean collecting) {
        Map<String, Object> download = new LinkedHashMap<>();
        download.put("httpPort", httpPort);
        download.put("path", "/api/v1/agent/workspaces/" + w.getId() + "/starter");
        download.put("token", WorkspaceArchives.token(agentSecret, w.getId(), computerId));
        download.put("sizeBytes", w.getFileSize());
        download.put("sha256", w.getFileSha256() == null ? null : w.getFileSha256().trim());
        Map<String, Object> p = new LinkedHashMap<>();
        p.put("workspaceId", w.getId());
        p.put("title", w.getTitle());
        p.put("folderName", w.getFolderName());
        p.put("durationMinutes", w.getDurationMinutes());
        p.put("startedAt", w.getStartedAt());
        p.put("deadlineAt", w.getDeadlineAt());
        p.put("serverNow", clock.get());
        p.put("download", download);
        p.put("upload", Map.of("path", "/api/v1/agent/workspaces/" + w.getId() + "/submission"));
        p.put("collecting", collecting);
        return p;
    }

    // ================================================================== nội bộ

    private DispatchResult sendStartToRoom(Workspace w) {
        Map<Integer, WorkspaceSubmission> rows = byComputer(w.getId());
        int dispatched = 0;
        List<Integer> skipped = new ArrayList<>();
        for (Computer c : computers.findByRoomIdOrderByComputerNameAsc(w.getRoomId())) {
            ClientSession s = registry.get(c.getId());
            if (s != null && s.sendJson(Opcode.WORKSPACE_START, startPayload(w, c.getId(), false))) {
                dispatched++;
                markSent(w, c.getId(), c.getComputerName(), rows);
            } else {
                skipped.add(c.getId());
            }
        }
        return new DispatchResult(dispatched, skipped);
    }

    /** Dòng của máy vừa được gửi START: chưa có → SENT; DOWNLOAD_FAILED → SENT (Agent tải lại). Trạng thái tốt hơn giữ nguyên. */
    private void markSent(Workspace w, Integer computerId, String computerName, Map<Integer, WorkspaceSubmission> rows) {
        WorkspaceSubmission row = rows.get(computerId);
        if (row != null && row.getState() != WorkspaceSubmissionState.DOWNLOAD_FAILED) return;
        if (row == null) row = new WorkspaceSubmission(w.getId(), computerId);
        row.setState(WorkspaceSubmissionState.SENT);
        row.setDetail(null);
        row = submissions.save(row);
        rows.put(computerId, row);
        publishProgress(w, rowDto(w, computerId, computerName, row));
    }

    private List<RowDto> rows(Workspace w) {
        Map<Integer, WorkspaceSubmission> subs = byComputer(w.getId());
        List<Computer> inRoom = computers.findByRoomIdOrderByComputerNameAsc(w.getRoomId());
        Set<Integer> roomIds = inRoom.stream().map(Computer::getId).collect(Collectors.toSet());
        Set<Integer> missing = subs.keySet().stream().filter(id -> !roomIds.contains(id)).collect(Collectors.toSet());
        List<Computer> others = new ArrayList<>();
        if (!missing.isEmpty()) computers.findAllById(missing).forEach(others::add);
        others.sort(Comparator.comparing(Computer::getComputerName, Comparator.nullsLast(String::compareTo)));
        Set<Integer> known = new HashSet<>(roomIds);
        others.forEach(c -> known.add(c.getId()));
        Map<Integer, GradeBrief> grades = grading.briefs(w.getId());
        Map<Integer, GradeBrief> g = grades == null ? Map.of() : grades;
        List<RowDto> out = new ArrayList<>();
        Stream.concat(inRoom.stream(), others.stream())
                .forEach(c -> out.add(rowDto(w, c.getId(), c.getComputerName(), subs.get(c.getId()), g.get(c.getId()))));
        // Máy đã bị xóa nhưng còn dòng (thường không xảy ra – CASCADE)
        missing.stream().filter(id -> !known.contains(id)).sorted()
                .forEach(id -> out.add(rowDto(w, id, "#" + id, subs.get(id), g.get(id))));
        return out;
    }

    /** Dòng lẻ (sự kiện /progress): điểm đọc riêng – chỉ khi bài tập có cấu hình chấm hoặc dòng đã nộp. */
    private RowDto rowDto(Workspace w, Integer computerId, String computerName, WorkspaceSubmission s) {
        GradeBrief grade = s != null && s.getSubmittedAt() != null ? grading.brief(w.getId(), computerId) : null;
        return rowDto(w, computerId, computerName, s, grade);
    }

    private RowDto rowDto(Workspace w, Integer computerId, String computerName, WorkspaceSubmission s, GradeBrief grade) {
        boolean online = registry.isOnline(computerId);
        if (s == null) {
            return new RowDto(computerId, computerName, online, null, null, null, null, null, null, null, null, null, null,
                    grade);
        }
        String fileName = s.getSubmittedAt() == null ? null
                : WorkspaceArchives.submissionFileName(s.getStudentCode(), s.getStudentName(), w.getTitle(), computerName);
        return new RowDto(computerId, computerName, online, s.getState(), s.getDetail(), s.getStudentCode(),
                s.getStudentName(), s.getDownloadedAt(), s.getSubmittedAt(), s.getLateSeconds(), s.getFileSize(),
                s.getFileCount(), fileName, grade);
    }

    static Counts counts(Collection<WorkspaceSubmission> subs, Set<Integer> computersInRoom) {
        Set<Integer> all = new HashSet<>(computersInRoom);
        int ready = 0, submitted = 0, failed = 0;
        for (WorkspaceSubmission s : subs) {
            all.add(s.getComputerId());
            switch (s.getState()) {
                case READY -> ready++;
                case SUBMITTED -> submitted++;
                case DOWNLOAD_FAILED, SUBMIT_FAILED -> failed++;
                default -> { }
            }
        }
        return new Counts(all.size(), ready, submitted, failed);
    }

    private static WorkspaceSummary summary(Workspace w, Counts counts, String createdByUsername) {
        return new WorkspaceSummary(w.getId(), w.getRoomId(), w.getTitle(), w.getFolderName(), w.getDurationMinutes(),
                w.getStatus(), w.getFileName(), w.getFileSize(), w.getFileCount(), w.getCreatedAt(), w.getStartedAt(),
                w.getDeadlineAt(), w.getCollectRequestedAt(), w.getClosedAt(), w.getCreatedBy(), counts,
                w.getGradingConfig() != null && !w.getGradingConfig().isNull(), createdByUsername);
    }

    private Map<Integer, WorkspaceSubmission> byComputer(Integer workspaceId) {
        Map<Integer, WorkspaceSubmission> m = new HashMap<>();
        for (WorkspaceSubmission s : submissions.findByWorkspaceId(workspaceId)) m.put(s.getComputerId(), s);
        return m;
    }

    /** /topic/workspaces/{id}/progress – row = null khi bài tập đổi trạng thái / gia hạn. */
    private void publishProgress(Workspace w, RowDto row) {
        Map<String, Object> ev = new LinkedHashMap<>();
        ev.put("workspaceId", w.getId());
        ev.put("status", w.getStatus().name());
        ev.put("deadlineAt", w.getDeadlineAt());
        ev.put("serverNow", clock.get());
        ev.put("row", row);
        publisher.send(topic(w.getId()), w.getRoomId(), ev);
    }

    static String topic(Integer id) {
        return "/topic/workspaces/" + id + "/progress";
    }

    private String computerName(Integer computerId) {
        ClientSession s = registry.get(computerId);
        if (s != null && s.computerName() != null) return s.computerName();
        return computers.findById(computerId).map(Computer::getComputerName).orElse("PC" + computerId);
    }

    private void requireActive(Workspace w) {
        if (!ACTIVE.contains(w.getStatus())) throw notActive();
    }

    private static ApiException notActive() {
        return ApiException.conflict("INVALID_STATE", "Bài tập không ở trạng thái đang chạy / đang thu");
    }

    private static ApiException alreadyActive() {
        return ApiException.conflict("WORKSPACE_ALREADY_ACTIVE", "Phòng máy đang có bài tập khác chưa kết thúc");
    }

    private static ApiException tooLarge() {
        return new ApiException(HttpStatus.PAYLOAD_TOO_LARGE, "PAYLOAD_TOO_LARGE", "File vượt giới hạn 50 MB");
    }

    private Workspace find(Integer id) {
        return workspaces.findById(id).orElseThrow(() -> ApiException.notFound("Không tìm thấy bài tập #" + id));
    }

    Path dirOf(Integer id) {
        return baseDir.resolve(String.valueOf(id));
    }

    Path submissionPath(Integer id, Integer computerId) {
        return dirOf(id).resolve(SUBMISSIONS).resolve(computerId + ".zip");
    }

    private static Map<String, Object> idOnly(Integer id) {
        return Map.of("workspaceId", id);
    }

    private static Integer uid(AuthUser u) {
        return u == null ? null : u.id();
    }

    /** Tên gốc của file .zip giảng viên chọn (bỏ phần thư mục), ≤ 255 ký tự. */
    static String originalName(String raw, String fallback) {
        if (raw == null || raw.isBlank()) return fallback;
        String n = raw.replace('\\', '/');
        n = n.substring(n.lastIndexOf('/') + 1).strip();
        if (n.isEmpty()) return fallback;
        return n.length() > 255 ? n.substring(n.length() - 255) : n;
    }

    static void moveAtomic(Path src, Path dst) throws IOException {
        try {
            Files.move(src, dst, StandardCopyOption.ATOMIC_MOVE, StandardCopyOption.REPLACE_EXISTING);
        } catch (AtomicMoveNotSupportedException e) {
            Files.move(src, dst, StandardCopyOption.REPLACE_EXISTING);
        }
    }

    private static void deleteQuietly(Path p) {
        if (p == null) return;
        try {
            Files.deleteIfExists(p);
        } catch (IOException e) {
            log.warn("Không xóa được file tạm {}: {}", p, e.toString());
        }
    }

    private static void deleteTree(Path dir) {
        if (!Files.exists(dir)) return;
        try (Stream<Path> walk = Files.walk(dir)) {
            walk.sorted(Comparator.reverseOrder()).forEach(WorkspaceService::deleteQuietly);
        } catch (IOException e) {
            log.warn("Không xóa được thư mục {}: {}", dir, e.toString());
        }
    }

    private static String clip(String s, int n) {
        if (s == null) return null;
        String t = s.strip();
        if (t.isEmpty()) return null;
        return t.length() <= n ? t : t.substring(0, n);
    }
}
