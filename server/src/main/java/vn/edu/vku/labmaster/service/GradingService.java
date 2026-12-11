package vn.edu.vku.labmaster.service;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ArrayNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.context.event.ApplicationReadyEvent;
import org.springframework.context.event.EventListener;
import org.springframework.stereotype.Service;
import vn.edu.vku.labmaster.config.LabmasterProperties;
import vn.edu.vku.labmaster.dto.ApiException;
import vn.edu.vku.labmaster.dto.GradingDtos.*;
import vn.edu.vku.labmaster.entity.*;
import vn.edu.vku.labmaster.repository.*;
import vn.edu.vku.labmaster.security.AuthUser;
import vn.edu.vku.labmaster.service.grading.*;
import vn.edu.vku.labmaster.websocket.ComputerStatusPublisher;

import java.io.IOException;
import java.math.BigDecimal;
import java.math.RoundingMode;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.Paths;
import java.time.LocalDateTime;
import java.time.temporal.ChronoUnit;
import java.util.*;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.Semaphore;
import java.util.concurrent.atomic.AtomicLong;
import java.util.concurrent.atomic.AtomicReference;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import java.util.stream.Stream;

/**
 * v1.16 – chấm tự động bài tập Java (docs/03 Mục 20.1–20.7, docs/05 Mục 15).
 *
 * <ul>
 *   <li>Mỗi lần bài nộp được lưu ({@link WorkspaceService#agentSubmit}) và bài tập có {@code grading_config} → xếp hàng
 *   ({@link GradingQueue}, 2 luồng). Đổi cấu hình KHÔNG tự chấm lại (giảng viên bấm "Chấm lại").</li>
 *   <li>Mọi lần ghi {@code workspace_grades} chạy trong khóa theo (bài tập, máy) → máy chấm không ghi đè điểm sửa tay
 *   và ngược lại.</li>
 *   <li>Nộp lại khi bài cũ còn trong hàng đợi / đang chấm: chỉ lần xếp hàng MỚI NHẤT được ghi kết quả.</li>
 * </ul>
 */
@Service
public class GradingService {

    private static final Logger log = LoggerFactory.getLogger(GradingService.class);
    private static final ObjectMapper MAPPER = new ObjectMapper();
    static final String NOT_CONFIGURED = "Bài tập chưa cấu hình chấm tự động";
    static final int SOLUTION_MAX_FILES = 20;
    static final int SOLUTION_MAX_BYTES = 200 * 1024;
    private static final Pattern PUBLIC_TYPE = Pattern.compile(
            "\\bpublic\\s+(?:(?:final|abstract|sealed|strictfp)\\s+)*(?:class|record|enum|interface)\\s+([A-Za-z_$][A-Za-z0-9_$]*)");
    private static final Pattern ANY_CLASS = Pattern.compile("\\bclass\\s+([A-Za-z_$][A-Za-z0-9_$]*)");
    private static final Pattern VERSION = Pattern.compile("version \"([^\"]+)\"");

    private final WorkspaceRepository workspaces;
    private final WorkspaceSubmissionRepository submissions;
    private final WorkspaceGradeRepository grades;
    private final ComputerRepository computers;
    private final UserRepository users;
    private final ComputerStatusPublisher publisher;
    private final AuditService audit;
    private final GradingQueue queue;
    private final JavaGrader grader;
    private final ProcessRunner runner;
    private final Path baseDir;

    private final Object[] stripes = new Object[64];
    private final AtomicLong seq = new AtomicLong();
    private final Map<String, Long> latest = new ConcurrentHashMap<>();
    private final Semaphore solutionSlots = new Semaphore(2);
    private final AtomicReference<JavaStatus> javaStatus = new AtomicReference<>();

    record JavaStatus(boolean available, String version, long checkedAt) {}

    @Autowired
    public GradingService(WorkspaceRepository workspaces, WorkspaceSubmissionRepository submissions,
                          WorkspaceGradeRepository grades, ComputerRepository computers, UserRepository users,
                          ComputerStatusPublisher publisher, AuditService audit, GradingQueue queue,
                          LabmasterProperties props,
                          @Value("${labmaster.grading.work-dir:}") String workDir,
                          @Value("${labmaster.grading.javac:}") String javac,
                          @Value("${labmaster.grading.java:}") String java) {
        this(workspaces, submissions, grades, computers, users, publisher, audit, queue, props,
                new JavaGrader(new LocalProcessRunner(), JavaGrader.Tools.detect(javac, java), workRoot(workDir)),
                new LocalProcessRunner());
    }

    /** Kiểm thử: máy chấm / runner tùy chọn. */
    GradingService(WorkspaceRepository workspaces, WorkspaceSubmissionRepository submissions,
                   WorkspaceGradeRepository grades, ComputerRepository computers, UserRepository users,
                   ComputerStatusPublisher publisher, AuditService audit, GradingQueue queue,
                   LabmasterProperties props, JavaGrader grader, ProcessRunner runner) {
        this.workspaces = workspaces;
        this.submissions = submissions;
        this.grades = grades;
        this.computers = computers;
        this.users = users;
        this.publisher = publisher;
        this.audit = audit;
        this.queue = queue;
        this.grader = grader;
        this.runner = runner;
        this.baseDir = Paths.get(props.workspaceDir()).toAbsolutePath().normalize();
        for (int i = 0; i < stripes.length; i++) stripes[i] = new Object();
    }

    static Path workRoot(String cfg) {
        if (cfg != null && !cfg.isBlank()) return Paths.get(cfg.strip()).toAbsolutePath().normalize();
        return Paths.get(System.getProperty("java.io.tmpdir"), "labmaster-grading").toAbsolutePath().normalize();
    }

    // ================================================================== khởi động

    /** Bài còn QUEUED / RUNNING lúc Server tắt → xếp hàng lại; dọn thư mục chấm tạm còn sót. */
    @EventListener(ApplicationReadyEvent.class)
    public void onReady() {
        cleanWorkRoot();
        try {
            List<WorkspaceGrade> stuck = grades.findByStatusIn(List.of(GradeStatus.QUEUED, GradeStatus.RUNNING));
            for (WorkspaceGrade g : stuck) {
                workspaces.findById(g.getWorkspaceId()).ifPresent(w -> enqueue(w, g.getComputerId()));
            }
            if (!stuck.isEmpty()) log.info("Chấm bài: xếp hàng lại {} bài còn dở từ lần chạy trước", stuck.size());
        } catch (RuntimeException e) {
            log.warn("Không xếp hàng lại được bài chấm dở: {}", e.toString());
        }
    }

    private void cleanWorkRoot() {
        Path root = grader.workRoot();
        if (!Files.isDirectory(root)) return;
        try (Stream<Path> s = Files.list(root)) {
            s.forEach(p -> {
                try (Stream<Path> walk = Files.walk(p)) {
                    walk.sorted(Comparator.reverseOrder()).forEach(x -> x.toFile().delete());
                } catch (IOException ignored) {
                    // bỏ qua
                }
            });
        } catch (IOException e) {
            log.debug("Không dọn được {}: {}", root, e.toString());
        }
    }

    // ================================================================== 20.1 / 20.2 cấu hình

    public GradingInfo info(Workspace w) {
        JavaStatus js = javaStatus();
        GradingConfig cfg = parseStored(w);
        return new GradingInfo(cfg == null ? null : cfg.toJson(), js.available(), js.version());
    }

    public GradingInfo updateConfig(Workspace w, GradingUpdate body, AuthUser user) {
        GradingConfig cfg = GradingConfig.parse(body == null ? null : body.config());
        boolean regrade = body != null && Boolean.TRUE.equals(body.regrade());
        String json = cfg == null ? null : cfg.toJson().toString();
        workspaces.setGradingConfig(w.getId(), json);
        w.setGradingConfig(cfg == null ? null : cfg.toJson());
        int queued = 0;
        if (cfg != null && regrade) queued = enqueueAll(w, null);
        audit.log(uid(user), null, "WORKSPACE_GRADING", "workspaceId=" + w.getId() + ", roomId=" + w.getRoomId()
                + (cfg == null ? ", disabled" : ", tests=" + cfg.tests().size() + ", maxScore=" + cfg.maxScore().toPlainString()
                + ", timeLimitMs=" + cfg.timeLimitMs() + ", compareMode=" + cfg.compareMode() + ", regrade=" + regrade
                + (regrade ? ", queued=" + queued : "")));
        return info(w);
    }

    /** null nếu không có / dữ liệu cũ hỏng (log WARN). */
    GradingConfig parseStored(Workspace w) {
        if (w.getGradingConfig() == null || w.getGradingConfig().isNull()) return null;
        try {
            return GradingConfig.parse(w.getGradingConfig());
        } catch (ApiException e) {
            log.warn("grading_config của bài tập #{} không hợp lệ: {}", w.getId(), e.getMessage());
            return null;
        }
    }

    /** Có javac + java chạy được không (kết quả thành công nhớ mãi; thất bại thử lại sau 60 s). */
    JavaStatus javaStatus() {
        JavaStatus cur = javaStatus.get();
        long now = System.currentTimeMillis();
        if (cur != null && (cur.available() || now - cur.checkedAt() < 60_000)) return cur;
        JavaStatus fresh = probe(now);
        javaStatus.set(fresh);
        return fresh;
    }

    private JavaStatus probe(long now) {
        try {
            Path dir = Files.createDirectories(grader.workRoot());
            ProcessRunner.Result javac = runner.run(List.of(grader.tools().javac(), "-version"), dir, null, 15_000, 4096, 4096);
            if (javac.timedOut() || javac.exitCode() != 0) return new JavaStatus(false, null, now);
            ProcessRunner.Result java = runner.run(List.of(grader.tools().java(), "-version"), dir, null, 15_000, 4096, 4096);
            if (java.timedOut() || java.exitCode() != 0) return new JavaStatus(false, null, now);
            String text = new String(java.stderr(), StandardCharsets.UTF_8) + new String(java.stdout(), StandardCharsets.UTF_8);
            Matcher m = VERSION.matcher(text);
            return new JavaStatus(true, m.find() ? m.group(1) : null, now);
        } catch (IOException | RuntimeException e) {
            log.warn("Không tìm thấy JDK để chấm bài (javac={}, java={}): {}", grader.tools().javac(), grader.tools().java(),
                    e.toString());
            return new JavaStatus(false, null, now);
        }
    }

    // ================================================================== 20.3 chạy lời giải mẫu

    public RunSolutionResult runSolution(Workspace w, RunSolutionRequest req) {
        if (req == null) throw ApiException.badRequest("Thiếu nội dung yêu cầu");
        GradingConfig cfg = req.config() != null && !req.config().isNull() ? GradingConfig.parse(req.config()) : parseStored(w);
        if (cfg == null) throw ApiException.badRequest("Cần cấu hình test (config) để chạy lời giải mẫu");
        List<SourceFiles.Source> sources = solutionSources(req);
        if (!solutionSlots.tryAcquire()) {
            throw ApiException.conflict("INVALID_STATE", "Máy chủ đang chạy lời giải mẫu khác – thử lại sau giây lát");
        }
        try {
            JavaGrader.Outcome o = grader.runSolution(sources, cfg);
            if (o.status() != GradeStatus.DONE) {
                return new RunSolutionResult(false, o.message(), o.mainClass(), List.of());
            }
            List<SolutionOutput> outs = o.tests().stream()
                    .map(t -> new SolutionOutput(t.name(), t.status(), t.actual(), t.timeMs(), t.stderr())).toList();
            return new RunSolutionResult(true, null, o.mainClass(), outs);
        } finally {
            solutionSlots.release();
        }
    }

    static List<SourceFiles.Source> solutionSources(RunSolutionRequest req) {
        List<SourceFiles.Source> out = new ArrayList<>();
        long total = 0;
        if (req.files() != null && !req.files().isEmpty()) {
            if (req.files().size() > SOLUTION_MAX_FILES) throw ApiException.badRequest("Tối đa " + SOLUTION_MAX_FILES + " file");
            Set<String> seen = new HashSet<>();
            for (SolutionFile f : req.files()) {
                if (f == null) throw ApiException.badRequest("File không hợp lệ");
                String p = SourceFiles.normalize(f.path());
                if (p == null || !p.toLowerCase(Locale.ROOT).endsWith(".java")) {
                    throw ApiException.badRequest("Đường dẫn file không hợp lệ (cần tên .java tương đối): " + f.path());
                }
                if (!seen.add(p.toLowerCase(Locale.ROOT))) throw ApiException.badRequest("Trùng file: " + p);
                byte[] b = (f.content() == null ? "" : f.content()).getBytes(StandardCharsets.UTF_8);
                total += b.length;
                out.add(new SourceFiles.Source(p, b));
            }
        } else if (req.code() != null && !req.code().isBlank()) {
            byte[] b = req.code().getBytes(StandardCharsets.UTF_8);
            total = b.length;
            out.add(new SourceFiles.Source(fileNameFor(req.code()), b));
        } else {
            throw ApiException.badRequest("Gửi 'files' (1–" + SOLUTION_MAX_FILES + " file) hoặc 'code'");
        }
        if (total > SOLUTION_MAX_BYTES) throw ApiException.badRequest("Tổng mã nguồn vượt 200 KB");
        return out;
    }

    /** Tên file từ {@code public class X} (không có → lớp đầu tiên → Main). */
    static String fileNameFor(String code) {
        String noComments = code.replaceAll("(?s)/\\*.*?\\*/", " ").replaceAll("//[^\\n]*", " ");
        Matcher m = PUBLIC_TYPE.matcher(noComments);
        if (m.find()) return m.group(1) + ".java";
        m = ANY_CLASS.matcher(noComments);
        if (m.find()) return m.group(1) + ".java";
        return "Main.java";
    }

    // ================================================================== xếp hàng / chấm

    /** WorkspaceService gọi sau khi lưu bài nộp (15.6). Không có cấu hình → bỏ qua. */
    public void onSubmissionSaved(Integer workspaceId, Integer computerId) {
        Workspace w = workspaces.findById(workspaceId).orElse(null);
        if (w == null || parseStored(w) == null) return;
        enqueue(w, computerId);
    }

    /** Xếp hàng mọi bài đã nộp (hoặc chỉ {@code only}). @return số bài được xếp hàng. */
    int enqueueAll(Workspace w, Collection<Integer> only) {
        int n = 0;
        for (WorkspaceSubmission s : submissions.findByWorkspaceId(w.getId())) {
            if (s.getSubmittedAt() == null) continue;
            if (only != null && !only.contains(s.getComputerId())) continue;
            enqueue(w, s.getComputerId());
            n++;
        }
        return n;
    }

    void enqueue(Workspace w, Integer computerId) {
        String key = key(w.getId(), computerId);
        long gen = seq.incrementAndGet();
        latest.put(key, gen);
        WorkspaceGrade row;
        synchronized (lock(key)) {
            row = grades.findByWorkspaceIdAndComputerId(w.getId(), computerId)
                    .orElseGet(() -> new WorkspaceGrade(w.getId(), computerId));
            row.setStatus(GradeStatus.QUEUED);
            row = grades.save(row);
        }
        publish(w, row);
        queue.submit(() -> grade(w.getId(), computerId, gen));
    }

    /** Chạy trên luồng của {@link GradingQueue}. */
    void grade(Integer workspaceId, Integer computerId, long gen) {
        String key = key(workspaceId, computerId);
        if (!Objects.equals(latest.get(key), gen)) return; // đã có lần xếp hàng mới hơn
        Workspace w = workspaces.findById(workspaceId).orElse(null);
        if (w == null) return;
        try {
            GradingConfig cfg = parseStored(w);
            if (cfg == null) {
                store(w, computerId, gen, new JavaGrader.Outcome(GradeStatus.ERROR, NOT_CONFIGURED, null, List.of(), null,
                        null, 0, 0), null);
                return;
            }
            WorkspaceGrade running = update(key, workspaceId, computerId, g -> g.setStatus(GradeStatus.RUNNING));
            if (running != null) publish(w, running);
            Path zip = submissionPath(workspaceId, computerId);
            if (!Files.isRegularFile(zip)) {
                store(w, computerId, gen, error("Không tìm thấy file bài nộp", cfg), null);
                return;
            }
            String hash = WorkspaceArchives.sha256Hex(zip);
            List<SourceFiles.Source> sources;
            try {
                sources = SourceFiles.javaFromZip(zip);
            } catch (SourceFiles.LimitExceededException e) {
                store(w, computerId, gen, new JavaGrader.Outcome(GradeStatus.COMPILE_ERROR, e.getMessage(), null, List.of(),
                        BigDecimal.ZERO.setScale(2), cfg.maxScore(), 0, cfg.tests().size()), hash);
                return;
            }
            JavaGrader.Outcome o = grader.grade(workspaceId + "-" + computerId, sources, cfg);
            store(w, computerId, gen, o, hash);
            log.info("Chấm bài tập #{} máy #{}: {} {}/{} điểm {}", workspaceId, computerId, o.status(), o.passed(),
                    o.total(), o.score());
        } catch (Exception e) {
            log.warn("Chấm bài tập #{} máy #{} lỗi: {}", workspaceId, computerId, e.toString());
            try {
                store(w, computerId, gen, new JavaGrader.Outcome(GradeStatus.ERROR, "Lỗi hệ thống khi chấm: " + e.getMessage(),
                        null, List.of(), null, null, 0, 0), null);
            } catch (RuntimeException ignored) {
                // DB lỗi – bỏ
            }
        }
    }

    private static JavaGrader.Outcome error(String msg, GradingConfig cfg) {
        return new JavaGrader.Outcome(GradeStatus.ERROR, msg, null, List.of(), null, cfg.maxScore(), 0, cfg.tests().size());
    }

    /** Ghi kết quả nếu vẫn là lần xếp hàng mới nhất. */
    private void store(Workspace w, Integer computerId, long gen, JavaGrader.Outcome o, String hash) {
        String key = key(w.getId(), computerId);
        WorkspaceGrade saved;
        synchronized (lock(key)) {
            if (!Objects.equals(latest.get(key), gen)) return;
            WorkspaceGrade g = grades.findByWorkspaceIdAndComputerId(w.getId(), computerId)
                    .orElseGet(() -> new WorkspaceGrade(w.getId(), computerId));
            g.setStatus(o.status());
            g.setScore(o.score());
            g.setMaxScore(o.maxScore());
            g.setPassed(o.status() == GradeStatus.ERROR ? null : o.passed());
            g.setTotal(o.status() == GradeStatus.ERROR && o.total() == 0 ? null : o.total());
            g.setCompileOutput(o.message());
            g.setResults(resultsJson(o.tests()));
            g.setMainClass(o.mainClass());
            g.setSubmissionHash(hash);
            g.setGradedAt(now());
            saved = grades.save(g);
            latest.remove(key, gen);
        }
        publish(w, saved);
    }

    private WorkspaceGrade update(String key, Integer wsId, Integer computerId, java.util.function.Consumer<WorkspaceGrade> f) {
        synchronized (lock(key)) {
            WorkspaceGrade g = grades.findByWorkspaceIdAndComputerId(wsId, computerId).orElse(null);
            if (g == null) return null;
            f.accept(g);
            return grades.save(g);
        }
    }

    static ArrayNode resultsJson(List<JavaGrader.TestOutcome> tests) {
        ArrayNode arr = MAPPER.createArrayNode();
        for (JavaGrader.TestOutcome t : tests) {
            ObjectNode o = arr.addObject();
            o.put("name", t.name());
            o.put("status", t.status());
            o.put("points", t.points());
            o.put("earned", t.earned());
            o.put("timeMs", t.timeMs());
            o.put("actual", t.actual());
            o.put("stderr", t.stderr());
        }
        return arr;
    }

    // ================================================================== 20.4 – 20.7 điểm

    public GradesOverview overview(Workspace w) {
        GradingConfig cfg = parseStored(w);
        Map<Integer, WorkspaceGrade> byComputer = gradeMap(w.getId());
        List<WorkspaceSubmission> subs = submitted(w.getId());
        Map<Integer, String> names = computerNames(subs.stream().map(WorkspaceSubmission::getComputerId).toList());
        Map<Integer, String> usernames = usernames(byComputer.values().stream().map(WorkspaceGrade::getOverrideBy).toList());
        List<GradeRow> rows = new ArrayList<>();
        int graded = 0, queued = 0, compileErrors = 0, full = 0;
        BigDecimal sum = BigDecimal.ZERO;
        int counted = 0;
        for (WorkspaceSubmission s : subs) {
            WorkspaceGrade g = byComputer.get(s.getComputerId());
            GradeRow r = row(s, g, names, usernames, cfg);
            rows.add(r);
            if (g == null) continue;
            switch (g.getStatus()) {
                case DONE, NO_SOURCE -> graded++;
                case COMPILE_ERROR -> {
                    graded++;
                    compileErrors++;
                }
                case QUEUED, RUNNING -> queued++;
                default -> { }
            }
            if (r.finalScore() != null) {
                sum = sum.add(normalised(r.finalScore(), r.maxScore(), cfg));
                counted++;
                if (r.maxScore() != null && r.finalScore().compareTo(r.maxScore()) >= 0) full++;
            }
        }
        rows.sort(Comparator.comparing(GradeRow::computerName, Comparator.nullsLast(String::compareTo)));
        BigDecimal avg = counted == 0 ? null : sum.divide(BigDecimal.valueOf(counted), 2, RoundingMode.HALF_UP);
        return new GradesOverview(cfg == null ? null : cfg.maxScore(), new GradeSummary(graded, queued, compileErrors, avg, full),
                rows);
    }

    /**
     * v1.19: quy điểm về thang maxScore HIỆN TẠI trước khi lấy trung bình. Trước đây đổi maxScore 10 → 100 mà chưa chấm
     * lại → dòng cũ 10/10 và dòng mới 50/100 cho trung bình 30 "trên 100".
     */
    static BigDecimal normalised(BigDecimal score, BigDecimal rowMax, GradingConfig cfg) {
        if (cfg == null || rowMax == null || rowMax.signum() <= 0 || rowMax.compareTo(cfg.maxScore()) == 0) return score;
        return score.multiply(cfg.maxScore()).divide(rowMax, 4, RoundingMode.HALF_UP);
    }

    public GradeDetail detail(Workspace w, Integer computerId) {
        WorkspaceSubmission s = requireSubmitted(w, computerId);
        GradingConfig cfg = parseStored(w);
        WorkspaceGrade g = grades.findByWorkspaceIdAndComputerId(w.getId(), computerId).orElse(null);
        Map<Integer, String> names = computerNames(List.of(computerId));
        Map<Integer, String> usernames = usernames(g == null ? List.of() : Collections.singletonList(g.getOverrideBy()));
        GradeRow r = row(s, g, names, usernames, cfg);
        List<TestResultDto> results = new ArrayList<>();
        if (g != null && g.getResults() != null && g.getResults().isArray()) {
            JsonNode arr = g.getResults();
            for (int i = 0; i < arr.size(); i++) {
                JsonNode x = arr.get(i);
                String name = x.path("name").asText(null);
                GradingConfig.TestCase tc = cfg != null && i < cfg.tests().size() && cfg.tests().get(i).name().equals(name)
                        ? cfg.tests().get(i) : null;
                results.add(new TestResultDto(name, x.path("status").asText(null), intOrNull(x, "points"),
                        intOrNull(x, "earned"), x.hasNonNull("timeMs") ? x.get("timeMs").asLong() : null,
                        tc == null ? null : tc.input(), tc == null ? null : tc.expected(), textOrNull(x, "actual"),
                        textOrNull(x, "stderr"), tc != null && tc.hidden()));
            }
        }
        return new GradeDetail(r.computerId(), r.computerName(), r.studentCode(), r.studentName(), r.status(), r.score(),
                r.finalScore(), r.maxScore(), r.passed(), r.total(), r.gradedAt(), r.overrideScore(), r.overrideNote(),
                r.overrideBy(), r.submittedAt(), g == null ? null : g.getCompileOutput(), g == null ? null : g.getMainClass(),
                results);
    }

    public RegradeResult regrade(Workspace w, RegradeRequest req, AuthUser user) {
        if (parseStored(w) == null) throw ApiException.conflict("INVALID_STATE", NOT_CONFIGURED);
        List<Integer> only = req == null || req.computerIds() == null || req.computerIds().isEmpty() ? null : req.computerIds();
        int n = enqueueAll(w, only == null ? null : new HashSet<>(only));
        audit.log(uid(user), null, "WORKSPACE_REGRADE", "workspaceId=" + w.getId() + ", roomId=" + w.getRoomId()
                + ", queued=" + n + (only == null ? "" : ", computerIds=" + only));
        return new RegradeResult(n);
    }

    public GradeRow override(Workspace w, Integer computerId, OverrideRequest req, AuthUser user) {
        WorkspaceSubmission s = requireSubmitted(w, computerId);
        GradingConfig cfg = parseStored(w);
        BigDecimal score = req == null ? null : req.score();
        String note = req == null || req.note() == null || req.note().isBlank() ? null : req.note().strip();
        if (note != null && note.length() > 500) throw ApiException.badRequest("Ghi chú tối đa 500 ký tự");
        String key = key(w.getId(), computerId);
        WorkspaceGrade saved;
        synchronized (lock(key)) {
            WorkspaceGrade g = grades.findByWorkspaceIdAndComputerId(w.getId(), computerId).orElse(null);
            if (g == null) {
                throw ApiException.conflict("INVALID_STATE", cfg == null ? NOT_CONFIGURED : "Bài nộp chưa được chấm");
            }
            validateOverride(score, g.getMaxScore() != null ? g.getMaxScore() : cfg == null ? null : cfg.maxScore());
            if (score == null) {
                g.setOverrideScore(null);
                g.setOverrideNote(null);
                g.setOverrideBy(null);
                g.setOverrideAt(null);
            } else {
                g.setOverrideScore(score.setScale(2, RoundingMode.HALF_UP));
                g.setOverrideNote(note);
                g.setOverrideBy(uid(user));
                g.setOverrideAt(now());
            }
            saved = grades.save(g);
        }
        String pc = computerNames(List.of(computerId)).get(computerId);
        audit.log(uid(user), computerId, "WORKSPACE_GRADE_OVERRIDE", "workspaceId=" + w.getId() + ", roomId=" + w.getRoomId()
                + ", computer=" + pc + (score == null ? ", CLEARED" : ", score=" + saved.getOverrideScore().toPlainString()));
        publish(w, saved);
        return row(s, saved, Map.of(computerId, pc), usernames(Collections.singletonList(saved.getOverrideBy())), cfg);
    }

    /** 0 ≤ score ≤ maxScore, tối đa 2 số lẻ; null hợp lệ (= bỏ sửa tay). */
    static void validateOverride(BigDecimal score, BigDecimal maxScore) {
        if (score == null) return;
        if (score.signum() < 0) throw ApiException.badRequest("Điểm không được âm");
        if (maxScore != null && score.compareTo(maxScore) > 0) {
            throw ApiException.badRequest("Điểm không được vượt điểm tối đa " + maxScore.stripTrailingZeros().toPlainString());
        }
        if (score.stripTrailingZeros().scale() > 2) throw ApiException.badRequest("Điểm tối đa 2 chữ số thập phân");
    }

    // ================================================================== cho WorkspaceService (15.3 / CSV)

    /** Tóm tắt điểm theo máy của 1 bài tập. */
    public Map<Integer, GradeBrief> briefs(Integer workspaceId) {
        Map<Integer, GradeBrief> m = new HashMap<>();
        for (WorkspaceGrade g : grades.findByWorkspaceId(workspaceId)) m.put(g.getComputerId(), brief(g));
        return m;
    }

    public GradeBrief brief(Integer workspaceId, Integer computerId) {
        return grades.findByWorkspaceIdAndComputerId(workspaceId, computerId).map(GradingService::brief).orElse(null);
    }

    static GradeBrief brief(WorkspaceGrade g) {
        return new GradeBrief(g.getStatus(), g.getScore(), g.finalScore(), g.getMaxScore(), g.getPassed(), g.getTotal());
    }

    // ================================================================== nội bộ

    private GradeRow row(WorkspaceSubmission s, WorkspaceGrade g, Map<Integer, String> names, Map<Integer, String> usernames,
                         GradingConfig cfg) {
        Integer cid = s.getComputerId();
        String name = names.getOrDefault(cid, "#" + cid);
        if (g == null) {
            return new GradeRow(cid, name, s.getStudentCode(), s.getStudentName(), null, null, null,
                    cfg == null ? null : cfg.maxScore(), null, null, null, null, null, null, s.getSubmittedAt());
        }
        BigDecimal max = g.getMaxScore() != null ? g.getMaxScore() : cfg == null ? null : cfg.maxScore();
        return new GradeRow(cid, name, s.getStudentCode(), s.getStudentName(), g.getStatus(), g.getScore(), g.finalScore(),
                max, g.getPassed(), g.getTotal(), g.getGradedAt(), g.getOverrideScore(), g.getOverrideNote(),
                g.getOverrideBy() == null ? null : usernames.get(g.getOverrideBy()), s.getSubmittedAt());
    }

    private WorkspaceSubmission requireSubmitted(Workspace w, Integer computerId) {
        return submissions.findByWorkspaceIdAndComputerId(w.getId(), computerId)
                .filter(s -> s.getSubmittedAt() != null)
                .orElseThrow(() -> ApiException.notFound("Máy #" + computerId + " chưa nộp bài tập #" + w.getId()));
    }

    private List<WorkspaceSubmission> submitted(Integer workspaceId) {
        return submissions.findByWorkspaceId(workspaceId).stream().filter(s -> s.getSubmittedAt() != null).toList();
    }

    private Map<Integer, WorkspaceGrade> gradeMap(Integer workspaceId) {
        Map<Integer, WorkspaceGrade> m = new HashMap<>();
        for (WorkspaceGrade g : grades.findByWorkspaceId(workspaceId)) m.put(g.getComputerId(), g);
        return m;
    }

    Map<Integer, String> computerNames(Collection<Integer> ids) {
        Map<Integer, String> m = new HashMap<>();
        if (ids.isEmpty()) return m;
        computers.findAllById(new HashSet<>(ids)).forEach(c -> m.put(c.getId(), c.getComputerName()));
        return m;
    }

    Map<Integer, String> usernames(Collection<Integer> ids) {
        Set<Integer> set = new HashSet<>();
        for (Integer i : ids) if (i != null) set.add(i);
        Map<Integer, String> m = new HashMap<>();
        if (set.isEmpty()) return m;
        users.findAllById(set).forEach(u -> m.put(u.getId(), u.getUsername()));
        return m;
    }

    /** /topic/workspaces/{id}/grading – mỗi lần trạng thái chấm 1 bài đổi. */
    private void publish(Workspace w, WorkspaceGrade g) {
        Map<String, Object> ev = new LinkedHashMap<>();
        ev.put("type", "GRADE");
        ev.put("workspaceId", w.getId());
        ev.put("computerId", g.getComputerId());
        ev.put("status", g.getStatus().name());
        ev.put("score", g.getScore());
        ev.put("finalScore", g.finalScore());
        ev.put("passed", g.getPassed());
        ev.put("total", g.getTotal());
        publisher.send(topic(w.getId()), w.getRoomId(), ev);
    }

    public static String topic(Integer workspaceId) {
        return "/topic/workspaces/" + workspaceId + "/grading";
    }

    Path submissionPath(Integer workspaceId, Integer computerId) {
        return baseDir.resolve(String.valueOf(workspaceId)).resolve(WorkspaceService.SUBMISSIONS).resolve(computerId + ".zip");
    }

    private Object lock(String key) {
        return stripes[Math.floorMod(key.hashCode(), stripes.length)];
    }

    private static String key(Integer ws, Integer c) {
        return ws + ":" + c;
    }

    private static LocalDateTime now() {
        return LocalDateTime.now().truncatedTo(ChronoUnit.SECONDS);
    }

    private static Integer uid(AuthUser u) {
        return u == null ? null : u.id();
    }

    private static Integer intOrNull(JsonNode x, String f) {
        return x.hasNonNull(f) ? x.get(f).asInt() : null;
    }

    private static String textOrNull(JsonNode x, String f) {
        return x.hasNonNull(f) ? x.get(f).asText() : null;
    }
}
