package vn.edu.vku.labmaster.service;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ArrayNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Service;
import vn.edu.vku.labmaster.config.LabmasterProperties;
import vn.edu.vku.labmaster.dto.ApiException;
import vn.edu.vku.labmaster.dto.GradingDtos.*;
import vn.edu.vku.labmaster.entity.*;
import vn.edu.vku.labmaster.repository.*;
import vn.edu.vku.labmaster.security.AuthUser;
import vn.edu.vku.labmaster.service.grading.GradingQueue;
import vn.edu.vku.labmaster.service.grading.SimilarityAnalyzer;
import vn.edu.vku.labmaster.service.grading.SourceFiles;
import vn.edu.vku.labmaster.websocket.ComputerStatusPublisher;

import java.io.IOException;
import java.math.BigDecimal;
import java.nio.charset.StandardCharsets;
import java.nio.file.*;
import java.time.LocalDateTime;
import java.time.temporal.ChronoUnit;
import java.util.*;
import java.util.concurrent.ConcurrentHashMap;

/**
 * v1.16 – phân tích độ giống (docs/03 Mục 20.8–20.11, ADR-019). Chạy KHÔNG đồng bộ trên {@link GradingQueue}.
 * Cặp lưu ở {@code workspace_similarity}; thông tin của lần chạy (mức nền, số bài được so, bài bị bỏ qua) lưu ở file
 * {@code <workspace.dir>/<id>/similarity.json} (không cần thêm bảng). Phân tích lại GIỮ quyết định xem xét của giảng viên.
 */
@Service
public class SimilarityService {

    private static final Logger log = LoggerFactory.getLogger(SimilarityService.class);
    static final String META = "similarity.json";
    static final int FILE_LIMIT = 200 * 1024;
    private static final ObjectMapper MAPPER = new ObjectMapper();

    private final WorkspaceSubmissionRepository submissions;
    private final WorkspaceSimilarityRepository pairs;
    private final ComputerRepository computers;
    private final UserRepository users;
    private final ComputerStatusPublisher publisher;
    private final AuditService audit;
    private final GradingQueue queue;
    private final Path baseDir;
    /** workspaceId → "RUNNING" hoặc thông báo lỗi của lần chạy gần nhất ("ERROR:…"). */
    private final Map<Integer, String> state = new ConcurrentHashMap<>();
    private final Map<Integer, Object> locks = new ConcurrentHashMap<>();

    public SimilarityService(WorkspaceSubmissionRepository submissions, WorkspaceSimilarityRepository pairs,
                             ComputerRepository computers, UserRepository users, ComputerStatusPublisher publisher,
                             AuditService audit, GradingQueue queue, LabmasterProperties props) {
        this.submissions = submissions;
        this.pairs = pairs;
        this.computers = computers;
        this.users = users;
        this.publisher = publisher;
        this.audit = audit;
        this.queue = queue;
        this.baseDir = Paths.get(props.workspaceDir()).toAbsolutePath().normalize();
    }

    // ================================================================== 20.8 chạy phân tích

    public AnalyzeResult analyze(Workspace w, AuthUser user) {
        long n = submitted(w.getId()).stream().filter(s -> Files.isRegularFile(submissionPath(w.getId(), s.getComputerId())))
                .count();
        if (n < 2) throw ApiException.conflict("INVALID_STATE", "Cần ít nhất 2 bài nộp");
        boolean[] started = {false};
        state.compute(w.getId(), (k, v) -> {
            if ("RUNNING".equals(v)) return v;
            started[0] = true;
            return "RUNNING";
        });
        if (!started[0]) return new AnalyzeResult("RUNNING"); // đang chạy – không chạy chồng
        queue.submit(() -> run(w));
        log.info("Phân tích độ giống bài tập #{} ({} bài nộp) – user #{}", w.getId(), n, user == null ? null : user.id());
        return new AnalyzeResult("RUNNING");
    }

    void run(Workspace w) {
        Integer id = w.getId();
        try {
            List<SimilarityAnalyzer.Submission> subs = new ArrayList<>();
            List<SimilarityAnalyzer.Skipped> unreadable = new ArrayList<>();
            for (WorkspaceSubmission s : submitted(id)) {
                Path zip = submissionPath(id, s.getComputerId());
                if (!Files.isRegularFile(zip)) continue;
                try {
                    subs.add(new SimilarityAnalyzer.Submission(s.getComputerId(), readJava(zip)));
                } catch (SourceFiles.LimitExceededException e) {
                    unreadable.add(new SimilarityAnalyzer.Skipped(s.getComputerId(), e.getMessage()));
                } catch (IOException e) {
                    unreadable.add(new SimilarityAnalyzer.Skipped(s.getComputerId(), "Không đọc được bài nộp"));
                }
            }
            SimilarityAnalyzer.Report report = SimilarityAnalyzer.analyze(subs, starter(id));
            LocalDateTime now = now();
            synchronized (lock(id)) {
                Merge m = merge(id, report.pairs(), pairs.findByWorkspaceId(id), now);
                if (!m.toDelete().isEmpty()) pairs.deleteAll(m.toDelete());
                if (!m.toSave().isEmpty()) pairs.saveAll(m.toSave());
            }
            List<SimilarityAnalyzer.Skipped> skipped = new ArrayList<>(report.skipped());
            skipped.addAll(unreadable);
            writeMeta(id, now, report, skipped);
            state.remove(id);
            log.info("Phân tích độ giống bài tập #{}: {} bài, trung vị {}, p90 {}", id, report.compared(), report.median(),
                    report.p90());
        } catch (Exception e) {
            log.warn("Phân tích độ giống bài tập #{} lỗi: {}", id, e.toString());
            state.put(id, "ERROR:" + (e.getMessage() == null ? e.toString() : e.getMessage()));
        }
        Map<String, Object> ev = new LinkedHashMap<>();
        ev.put("workspaceId", id);
        ev.put("type", "SIMILARITY_DONE");
        publisher.send(GradingService.topic(id), w.getRoomId(), ev);
    }

    record Merge(List<WorkspaceSimilarity> toSave, List<WorkspaceSimilarity> toDelete) {}

    /**
     * Gộp kết quả mới với các cặp đã lưu: cặp đã có GIỮ nguyên {@code review_*} (chỉ cập nhật số liệu / mức / lý do);
     * cặp mới mức ≠ NONE → thêm; cặp mức NONE → xóa nếu chưa được xem xét, nếu đã xem xét thì giữ (mức NONE) để không
     * mất quyết định của giảng viên; cặp không còn trong kết quả (bài bị bỏ qua / không còn) → xóa.
     */
    static Merge merge(Integer workspaceId, List<SimilarityAnalyzer.Pair> fresh, List<WorkspaceSimilarity> existing,
                       LocalDateTime now) {
        Map<String, WorkspaceSimilarity> old = new HashMap<>();
        for (WorkspaceSimilarity e : existing) old.put(e.getComputerA() + ":" + e.getComputerB(), e);
        List<WorkspaceSimilarity> save = new ArrayList<>(), delete = new ArrayList<>();
        for (SimilarityAnalyzer.Pair p : fresh) {
            int a = Math.min(p.a(), p.b()), b = Math.max(p.a(), p.b());
            WorkspaceSimilarity e = old.remove(a + ":" + b);
            boolean reviewed = e != null && e.getReviewStatus() != SimilarityReview.PENDING;
            if (p.level() == SimilarityLevel.NONE && !reviewed) {
                if (e != null) delete.add(e);
                continue;
            }
            if (e == null) e = new WorkspaceSimilarity(workspaceId, a, b);
            e.setStructural(BigDecimal.valueOf(p.structural()).setScale(3, java.math.RoundingMode.HALF_UP));
            e.setVerbatim(BigDecimal.valueOf(p.verbatim()).setScale(3, java.math.RoundingMode.HALF_UP));
            e.setLevel(p.level());
            e.setReasons(reasonsJson(p.reasons()));
            e.setComputedAt(now);
            save.add(e);
        }
        delete.addAll(old.values());
        return new Merge(save, delete);
    }

    static ArrayNode reasonsJson(List<SimilarityAnalyzer.Reason> reasons) {
        ArrayNode arr = MAPPER.createArrayNode();
        for (SimilarityAnalyzer.Reason r : reasons) arr.addObject().put("code", r.code()).put("text", r.text());
        return arr;
    }

    // ================================================================== 20.9 kết quả

    public SimilarityOverview overview(Workspace w) {
        Integer id = w.getId();
        List<WorkspaceSubmission> subs = submitted(id);
        Map<Integer, WorkspaceSubmission> byComputer = new HashMap<>();
        subs.forEach(s -> byComputer.put(s.getComputerId(), s));
        List<WorkspaceSimilarity> rows = pairs.findByWorkspaceId(id);
        Set<Integer> ids = new HashSet<>(byComputer.keySet());
        rows.forEach(r -> {
            ids.add(r.getComputerA());
            ids.add(r.getComputerB());
        });
        Map<Integer, String> names = computerNames(ids);
        Map<Integer, String> usernames = usernames(rows.stream().map(WorkspaceSimilarity::getReviewedBy).toList());
        List<PairDto> list = new ArrayList<>(rows.stream().map(r -> pairDto(r, byComputer, names, usernames)).toList());
        list.sort(Comparator.comparingInt((PairDto p) -> rank(p.level())).thenComparing(PairDto::structural,
                Comparator.reverseOrder()));
        JsonNode meta = readMeta(id);
        String st = state.get(id);
        String status;
        String error = null;
        if ("RUNNING".equals(st)) status = "RUNNING";
        else if (st != null && st.startsWith("ERROR:")) {
            status = "ERROR";
            error = st.substring(6);
        } else status = meta != null || !rows.isEmpty() ? "DONE" : "NONE";
        LocalDateTime computedAt = null;
        Integer compared = null;
        Baseline baseline = null;
        List<SkippedDto> skipped = new ArrayList<>();
        if (meta != null) {
            if (meta.hasNonNull("computedAt")) computedAt = LocalDateTime.parse(meta.get("computedAt").asText());
            compared = meta.path("compared").asInt();
            baseline = new Baseline(meta.path("baseline").path("median").asDouble(), meta.path("baseline").path("p90").asDouble());
            for (JsonNode s : meta.path("skipped")) {
                int cid = s.path("computerId").asInt();
                skipped.add(new SkippedDto(cid, names.getOrDefault(cid, computerName(cid)), s.path("reason").asText()));
            }
        } else if (!rows.isEmpty()) {
            computedAt = rows.stream().map(WorkspaceSimilarity::getComputedAt).filter(Objects::nonNull)
                    .max(Comparator.naturalOrder()).orElse(null);
        }
        return new SimilarityOverview(status, computedAt, compared, baseline, list, skipped, error);
    }

    // ================================================================== 20.10 so sánh 2 bài

    public PairDetail pairDetail(Workspace w, Integer x, Integer y) {
        Integer id = w.getId();
        if (Objects.equals(x, y)) throw ApiException.badRequest("Cần 2 máy khác nhau");
        int a = Math.min(x, y), b = Math.max(x, y);
        Map<Integer, WorkspaceSubmission> byComputer = new HashMap<>();
        for (WorkspaceSubmission s : submitted(id)) byComputer.put(s.getComputerId(), s);
        List<SimilarityAnalyzer.SourceFile> fa = filesOf(id, a, byComputer), fb = filesOf(id, b, byComputer);
        List<SimilarityAnalyzer.SourceFile> starter = starter(id);
        WorkspaceSimilarity row = pairs.findByWorkspaceIdAndComputerAAndComputerB(id, a, b).orElse(null);
        Map<Integer, String> names = computerNames(List.of(a, b));
        PairDto p;
        if (row != null) {
            p = pairDto(row, byComputer, names, usernames(Collections.singletonList(row.getReviewedBy())));
        } else {
            double[] s = SimilarityAnalyzer.compare(fa, fb, starter);
            p = new PairDto(student(a, byComputer, names), student(b, byComputer, names), bd(s[0]), bd(s[1]),
                    SimilarityLevel.NONE, List.of(), SimilarityReview.PENDING, null, null, null);
        }
        List<MatchDto> matches = SimilarityAnalyzer.matches(fa, fb, starter).stream()
                .map(m -> new MatchDto(m.fileA(), m.linesA(), m.fileB(), m.linesB())).toList();
        return new PairDetail(p.a(), p.b(), p.structural(), p.verbatim(), p.level(), p.reasons(), p.reviewStatus(),
                p.reviewNote(), p.reviewedBy(), p.reviewedAt(), contents(fa), contents(fb), matches);
    }

    private List<SimilarityAnalyzer.SourceFile> filesOf(Integer id, Integer computerId, Map<Integer, WorkspaceSubmission> subs) {
        Path zip = submissionPath(id, computerId);
        if (!subs.containsKey(computerId) || !Files.isRegularFile(zip)) {
            throw ApiException.notFound("Máy #" + computerId + " chưa nộp bài tập #" + id);
        }
        try {
            return readJava(zip);
        } catch (IOException e) {
            throw ApiException.badRequest("Không đọc được bài nộp của máy #" + computerId + ": " + e.getMessage());
        }
    }

    private static List<FileContent> contents(List<SimilarityAnalyzer.SourceFile> files) {
        List<FileContent> out = new ArrayList<>();
        for (SimilarityAnalyzer.SourceFile f : files) {
            String c = f.content();
            if (c.length() > FILE_LIMIT) c = c.substring(0, FILE_LIMIT) + "\n…(đã cắt bớt – file vượt 200 KB)";
            out.add(new FileContent(f.path(), c));
        }
        return out;
    }

    // ================================================================== 20.11 xem xét

    public PairDto review(Workspace w, Integer x, Integer y, ReviewRequest req, AuthUser user) {
        SimilarityReview status;
        try {
            status = SimilarityReview.valueOf(req == null || req.status() == null ? "" : req.status().strip().toUpperCase());
        } catch (IllegalArgumentException e) {
            throw ApiException.badRequest("status phải là PENDING, NOT_COPIED hoặc SUSPECTED");
        }
        String note = req.note() == null || req.note().isBlank() ? null : req.note().strip();
        if (note != null && note.length() > 500) throw ApiException.badRequest("Ghi chú tối đa 500 ký tự");
        int a = Math.min(x, y), b = Math.max(x, y);
        WorkspaceSimilarity saved;
        SimilarityReview before;
        synchronized (lock(w.getId())) {
            WorkspaceSimilarity row = pairs.findByWorkspaceIdAndComputerAAndComputerB(w.getId(), a, b)
                    .orElseThrow(() -> ApiException.notFound("Cặp bài này chưa có trong kết quả phân tích độ giống"));
            before = row.getReviewStatus();
            applyReview(row, status, note, user == null ? null : user.id(), now());
            saved = pairs.save(row);
        }
        Map<Integer, String> names = computerNames(List.of(a, b));
        audit.log(user == null ? null : user.id(), null, "SIMILARITY_REVIEW", "workspaceId=" + w.getId() + ", roomId="
                + w.getRoomId() + ", pair=" + names.getOrDefault(a, "#" + a) + "/" + names.getOrDefault(b, "#" + b) + ": "
                + before + " -> " + status);
        Map<Integer, WorkspaceSubmission> byComputer = new HashMap<>();
        for (WorkspaceSubmission s : submitted(w.getId())) byComputer.put(s.getComputerId(), s);
        return pairDto(saved, byComputer, names, usernames(Collections.singletonList(saved.getReviewedBy())));
    }

    /** PENDING = đặt lại (xóa người / thời điểm xem xét). */
    static void applyReview(WorkspaceSimilarity row, SimilarityReview status, String note, Integer userId, LocalDateTime now) {
        row.setReviewStatus(status);
        row.setReviewNote(note);
        if (status == SimilarityReview.PENDING) {
            row.setReviewedBy(null);
            row.setReviewedAt(null);
        } else {
            row.setReviewedBy(userId);
            row.setReviewedAt(now);
        }
    }

    // ================================================================== nội bộ

    private PairDto pairDto(WorkspaceSimilarity r, Map<Integer, WorkspaceSubmission> subs, Map<Integer, String> names,
                            Map<Integer, String> usernames) {
        List<Reason> reasons = new ArrayList<>();
        if (r.getReasons() != null) {
            for (JsonNode n : r.getReasons()) reasons.add(new Reason(n.path("code").asText(), n.path("text").asText()));
        }
        return new PairDto(student(r.getComputerA(), subs, names), student(r.getComputerB(), subs, names), r.getStructural(),
                r.getVerbatim(), r.getLevel(), reasons, r.getReviewStatus(), r.getReviewNote(),
                r.getReviewedBy() == null ? null : usernames.get(r.getReviewedBy()), r.getReviewedAt());
    }

    private PairMember student(Integer cid, Map<Integer, WorkspaceSubmission> subs, Map<Integer, String> names) {
        WorkspaceSubmission s = subs.get(cid);
        return new PairMember(cid, names.getOrDefault(cid, "#" + cid), s == null ? null : s.getStudentCode(),
                s == null ? null : s.getStudentName());
    }

    static int rank(SimilarityLevel l) {
        return switch (l) {
            case HIGH -> 0;
            case REVIEW -> 1;
            case LOW -> 2;
            case NONE -> 3;
        };
    }

    private static List<SimilarityAnalyzer.SourceFile> readJava(Path zip) throws IOException {
        List<SimilarityAnalyzer.SourceFile> out = new ArrayList<>();
        for (SourceFiles.Source s : SourceFiles.javaFromZip(zip)) out.add(new SimilarityAnalyzer.SourceFile(s.path(), s.text()));
        return out;
    }

    private List<SimilarityAnalyzer.SourceFile> starter(Integer id) {
        Path p = baseDir.resolve(String.valueOf(id)).resolve(WorkspaceService.STARTER);
        if (!Files.isRegularFile(p)) return List.of();
        try {
            return readJava(p);
        } catch (IOException e) {
            log.warn("Không đọc được file .java của đề bài tập #{}: {}", id, e.toString());
            return List.of();
        }
    }

    private void writeMeta(Integer id, LocalDateTime now, SimilarityAnalyzer.Report report,
                           List<SimilarityAnalyzer.Skipped> skipped) throws IOException {
        ObjectNode o = MAPPER.createObjectNode();
        o.put("computedAt", now.toString());
        o.put("compared", report.compared());
        o.putObject("baseline").put("median", report.median()).put("p90", report.p90());
        ArrayNode arr = o.putArray("skipped");
        for (SimilarityAnalyzer.Skipped s : skipped) arr.addObject().put("computerId", s.computerId()).put("reason", s.reason());
        Path dir = Files.createDirectories(baseDir.resolve(String.valueOf(id)));
        Path tmp = Files.createTempFile(dir, ".similarity-", ".tmp");
        try {
            Files.writeString(tmp, MAPPER.writeValueAsString(o), StandardCharsets.UTF_8);
            WorkspaceService.moveAtomic(tmp, dir.resolve(META));
        } finally {
            Files.deleteIfExists(tmp);
        }
    }

    private JsonNode readMeta(Integer id) {
        Path p = baseDir.resolve(String.valueOf(id)).resolve(META);
        if (!Files.isRegularFile(p)) return null;
        try {
            return MAPPER.readTree(Files.readString(p, StandardCharsets.UTF_8));
        } catch (IOException e) {
            log.warn("Không đọc được {}: {}", p, e.toString());
            return null;
        }
    }

    private List<WorkspaceSubmission> submitted(Integer workspaceId) {
        return submissions.findByWorkspaceId(workspaceId).stream().filter(s -> s.getSubmittedAt() != null).toList();
    }

    private Map<Integer, String> computerNames(Collection<Integer> ids) {
        Map<Integer, String> m = new HashMap<>();
        if (ids.isEmpty()) return m;
        computers.findAllById(new HashSet<>(ids)).forEach(c -> m.put(c.getId(), c.getComputerName()));
        return m;
    }

    private String computerName(Integer id) {
        return "#" + id;
    }

    private Map<Integer, String> usernames(Collection<Integer> ids) {
        Set<Integer> set = new HashSet<>();
        for (Integer i : ids) if (i != null) set.add(i);
        Map<Integer, String> m = new HashMap<>();
        if (set.isEmpty()) return m;
        users.findAllById(set).forEach(u -> m.put(u.getId(), u.getUsername()));
        return m;
    }

    private Path submissionPath(Integer workspaceId, Integer computerId) {
        return baseDir.resolve(String.valueOf(workspaceId)).resolve(WorkspaceService.SUBMISSIONS).resolve(computerId + ".zip");
    }

    private Object lock(Integer id) {
        return locks.computeIfAbsent(id, k -> new Object());
    }

    private static BigDecimal bd(double d) {
        return BigDecimal.valueOf(d).setScale(3, java.math.RoundingMode.HALF_UP);
    }

    private static LocalDateTime now() {
        return LocalDateTime.now().truncatedTo(ChronoUnit.SECONDS);
    }
}
