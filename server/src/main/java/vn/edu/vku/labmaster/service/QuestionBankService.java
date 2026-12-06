package vn.edu.vku.labmaster.service;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.node.ArrayNode;
import com.fasterxml.jackson.databind.node.JsonNodeFactory;
import com.fasterxml.jackson.databind.node.ObjectNode;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import vn.edu.vku.labmaster.dto.ApiException;
import vn.edu.vku.labmaster.dto.ExamDtos.CreatedExam;
import vn.edu.vku.labmaster.dto.ExamDtos.FromBankRequest;
import vn.edu.vku.labmaster.dto.ExamDtos.MatrixRow;
import vn.edu.vku.labmaster.dto.QuestionBankDtos.*;
import vn.edu.vku.labmaster.entity.QuestionBankItem;
import vn.edu.vku.labmaster.entity.User;
import vn.edu.vku.labmaster.repository.QuestionBankRepository;
import vn.edu.vku.labmaster.repository.UserRepository;
import vn.edu.vku.labmaster.security.AuthUser;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.text.Collator;
import java.time.LocalDateTime;
import java.util.*;
import java.util.regex.Pattern;

/**
 * v1.17 – ngân hàng câu hỏi (docs/03 Mục 21, docs/05 Mục 16). Kho riêng từng giảng viên + "Dùng chung" tùy chọn;
 * chỉ người tạo sửa / xóa; ADMIN chỉ đọc (controller chặn ghi bằng {@code requireTeaching}). Tạo đề từ ngân hàng =
 * snapshot (sao chép) câu vào {@code exam_data} rồi đi đúng đường tạo ca thi thường (ADR-020).
 */
@Service
public class QuestionBankService {

    public static final String OWNER_ONLY = "Chỉ người tạo được sửa câu hỏi này";
    public static final int MAX_BULK = 500;
    public static final int MAX_IMPORT = 500;
    public static final int MAX_MATRIX_ROWS = 20;
    public static final int MIN_ATTEMPTS = 10;
    static final List<String> DIFF = ExamValidator.DIFFICULTIES;
    static final List<String> TYPES = List.of("SINGLE", "MULTIPLE", "TRUE_FALSE", "SHORT");
    private static final Pattern LETTER_PREFIX = Pattern.compile("^[A-F]\\.\\s*");

    private final QuestionBankRepository bank;
    private final UserRepository users;
    private final ExamService exams;
    private final AuditService audit;

    public QuestionBankService(QuestionBankRepository bank, UserRepository users, ExamService exams, AuditService audit) {
        this.bank = bank;
        this.users = users;
        this.exams = exams;
        this.audit = audit;
    }

    // ------------------------------------------------------------------ đọc (21.1, 21.2)

    public QuestionPage list(AuthUser user, String scope, String topic, String difficulty, String type, String q,
                             Boolean mismatch, Integer page, Integer size) {
        String sc = scope(scope);
        String diff = optEnum(difficulty, DIFF, "difficulty");
        String tp = optEnum(type, TYPES, "type");
        String topicKey = topic == null || topic.isBlank() ? null : key(topic);
        String needle = q == null || q.isBlank() ? null : q.trim().toLowerCase(Locale.ROOT);
        int pg = page == null || page < 0 ? 0 : page;
        int sz = size == null || size < 1 ? 50 : Math.min(size, 200);

        List<QuestionBankItem> rows = new ArrayList<>();
        for (QuestionBankItem it : bank.findVisible(user.id(), user.isAdmin())) {
            if (!inScope(sc, user, it.getOwnerId(), it.isShared())) continue;
            if (diff != null && !diff.equals(it.getDifficulty())) continue;
            if (tp != null && !tp.equals(it.getType())) continue;
            if (topicKey != null && !topicKey.equals(key(it.getTopic()))) continue;
            if (Boolean.TRUE.equals(mismatch) && !mismatch(it)) continue;
            if (needle != null && !matches(it.getContent(), needle)) continue;
            rows.add(it);
        }
        Collator col = collator();
        rows.sort(Comparator.<QuestionBankItem, String>comparing(QuestionBankItem::getTopic, col)
                .thenComparingInt(it -> DIFF.indexOf(it.getDifficulty()))
                .thenComparing(QuestionBankItem::getId));
        int from = (int) Math.min((long) pg * sz, rows.size());
        int to = Math.min(from + sz, rows.size());
        List<QuestionBankItem> slice = rows.subList(from, to);
        Map<Integer, String> names = ownerNames(slice);
        return new QuestionPage(slice.stream().map(it -> toDto(it, user, names)).toList(), rows.size(), pg, sz);
    }

    public List<TopicSummary> topics(AuthUser user, String scope) {
        String sc = scope(scope);
        Map<String, int[]> acc = new LinkedHashMap<>();   // key → [total, mine, easy, medium, hard]
        Map<String, String> display = new HashMap<>();
        List<QuestionBankRepository.Brief> briefs = new ArrayList<>(bank.findVisibleBrief(user.id(), user.isAdmin()));
        briefs.sort(Comparator.comparing(QuestionBankRepository.Brief::getId));
        for (QuestionBankRepository.Brief b : briefs) {
            if (!inScope(sc, user, b.getOwnerId(), b.isShared())) continue;
            String k = key(b.getTopic());
            display.putIfAbsent(k, b.getTopic());
            int[] a = acc.computeIfAbsent(k, x -> new int[5]);
            a[0]++;
            if (Objects.equals(b.getOwnerId(), user.id())) a[1]++;
            int d = DIFF.indexOf(b.getDifficulty());
            if (d >= 0) a[2 + d]++;
        }
        List<TopicSummary> out = new ArrayList<>();
        acc.forEach((k, a) -> out.add(new TopicSummary(display.get(k), a[0], a[1], a[2], a[3], a[4])));
        out.sort(Comparator.comparing(TopicSummary::topic, collator()));
        return out;
    }

    // ------------------------------------------------------------------ ghi (21.3–21.7)

    public QuestionDto create(QuestionUpsert body, AuthUser user) {
        if (body == null) throw ApiException.badRequest("Thiếu body");
        String topic = topic(body.topic());
        String diff = difficulty(body.difficulty());
        ObjectNode content = cleanContent(body.content());
        String type = ExamValidator.typeOf(content);
        String hash = contentHash(type, content);
        bank.findFirstByOwnerIdAndContentHash(user.id(), hash).ifPresent(d -> { throw duplicate(d.getId()); });
        QuestionBankItem it = new QuestionBankItem();
        it.setOwnerId(user.id());
        it.setTopic(topic);
        it.setDifficulty(diff);
        it.setType(type);
        it.setContent(content);
        it.setContentHash(hash);
        it.setShared(Boolean.TRUE.equals(body.shared()));
        it = saveUnique(it, user.id());
        audit.log(user.id(), null, "QBANK_CREATE", "question=#" + it.getId() + ", topic=" + it.getTopic());
        return toDto(it, user, Map.of(user.id(), user.username()));
    }

    public QuestionDto update(Integer id, QuestionUpsert body, AuthUser user) {
        if (body == null) throw ApiException.badRequest("Thiếu body");
        QuestionBankItem it = owned(id, user);
        String topic = topic(body.topic());
        String diff = difficulty(body.difficulty());
        ObjectNode content = cleanContent(body.content());
        String type = ExamValidator.typeOf(content);
        String hash = contentHash(type, content);
        bank.findFirstByOwnerIdAndContentHash(user.id(), hash)
                .filter(d -> !d.getId().equals(it.getId()))
                .ifPresent(d -> { throw duplicate(d.getId()); });
        it.setTopic(topic);
        it.setDifficulty(diff);
        it.setType(type);
        it.setContent(content);
        it.setContentHash(hash);
        if (body.shared() != null) it.setShared(body.shared());
        it.setUpdatedAt(LocalDateTime.now()); // thống kê giữ nguyên
        QuestionBankItem saved = saveUnique(it, user.id());
        audit.log(user.id(), null, "QBANK_UPDATE", "question=#" + saved.getId() + ", topic=" + saved.getTopic());
        return toDto(saved, user, Map.of(user.id(), user.username()));
    }

    public void delete(Integer id, AuthUser user) {
        QuestionBankItem it = owned(id, user);
        bank.delete(it); // ca thi đã tạo giữ bản sao trong exam_data
        audit.log(user.id(), null, "QBANK_DELETE", "question=#" + it.getId() + ", topic=" + it.getTopic());
    }

    @Transactional
    public BulkResult bulk(BulkRequest body, AuthUser user) {
        if (body == null || body.ids() == null || body.ids().isEmpty()) throw ApiException.badRequest("Chưa chọn câu hỏi nào");
        if (body.ids().size() > MAX_BULK) throw ApiException.badRequest("Tối đa " + MAX_BULK + " câu mỗi lần");
        String action = body.action() == null ? "" : body.action().trim().toUpperCase(Locale.ROOT);
        String value = switch (action) {
            case "SHARE", "UNSHARE", "DELETE" -> null;
            case "SET_TOPIC" -> topic(body.value());
            case "SET_DIFFICULTY" -> difficulty(body.value());
            default -> throw ApiException.badRequest("action phải là SHARE, UNSHARE, DELETE, SET_TOPIC hoặc SET_DIFFICULTY");
        };
        Set<Integer> ids = new LinkedHashSet<>();
        body.ids().forEach(i -> { if (i != null) ids.add(i); });
        List<QuestionBankItem> mine = new ArrayList<>();
        for (QuestionBankItem it : bank.findAllById(ids)) if (Objects.equals(it.getOwnerId(), user.id())) mine.add(it);
        int skipped = body.ids().size() - mine.size();
        LocalDateTime now = LocalDateTime.now();
        if ("DELETE".equals(action)) {
            bank.deleteAll(mine);
        } else {
            for (QuestionBankItem it : mine) {
                switch (action) {
                    case "SHARE" -> it.setShared(true);
                    case "UNSHARE" -> it.setShared(false);
                    case "SET_TOPIC" -> it.setTopic(value);
                    default -> it.setDifficulty(value);
                }
                it.setUpdatedAt(now);
            }
            bank.saveAll(mine);
        }
        audit.log(user.id(), null, "QBANK_BULK", "action=" + action + ", n=" + mine.size());
        return new BulkResult(mine.size(), skipped);
    }

    public ImportResult importItems(ImportRequest body, AuthUser user) {
        if (body == null || body.items() == null || body.items().isEmpty()) throw ApiException.badRequest("Không có câu hỏi nào để nhập");
        if (body.items().size() > MAX_IMPORT) throw ApiException.badRequest("Tối đa " + MAX_IMPORT + " câu mỗi lần nhập");
        String defTopic = body.defaultTopic() == null || body.defaultTopic().isBlank() ? null : topic(body.defaultTopic());
        String defDiff = body.defaultDifficulty() == null || body.defaultDifficulty().isBlank() ? null : difficulty(body.defaultDifficulty());
        boolean shared = Boolean.TRUE.equals(body.shared());

        List<ImportError> errors = new ArrayList<>();
        List<Integer> dupIndex = new ArrayList<>();
        Map<Integer, String> dupHash = new HashMap<>();     // index trùng → hash
        Map<String, QuestionBankItem> batch = new LinkedHashMap<>();
        Map<String, Integer> parsedHash = new HashMap<>();
        for (int i = 0; i < body.items().size(); i++) {
            ImportItem item = body.items().get(i);
            try {
                if (item == null) throw ApiException.badRequest("Dòng trống");
                String t = item.topic() == null || item.topic().isBlank() ? defTopic : topic(item.topic());
                String d = item.difficulty() == null || item.difficulty().isBlank() ? defDiff : difficulty(item.difficulty());
                if (t == null) throw ApiException.badRequest("Thiếu chủ đề (và không có chủ đề mặc định)");
                if (d == null) throw ApiException.badRequest("Thiếu độ khó (và không có độ khó mặc định)");
                ObjectNode content = cleanContent(item.content());
                String type = ExamValidator.typeOf(content);
                String hash = contentHash(type, content);
                if (batch.containsKey(hash)) {
                    dupIndex.add(i);
                    dupHash.put(i, hash);
                    continue;
                }
                QuestionBankItem it = new QuestionBankItem();
                it.setOwnerId(user.id());
                it.setTopic(t);
                it.setDifficulty(d);
                it.setType(type);
                it.setContent(content);
                it.setContentHash(hash);
                it.setShared(shared);
                batch.put(hash, it);
                parsedHash.put(hash, i);
            } catch (ApiException e) {
                errors.add(new ImportError(i, e.getMessage()));
            }
        }
        // trùng với kho hiện có
        Map<String, Integer> existing = new HashMap<>();
        if (!batch.isEmpty()) {
            for (QuestionBankItem it : bank.findByOwnerIdAndContentHashIn(user.id(), batch.keySet())) {
                existing.put(it.getContentHash(), it.getId());
            }
        }
        List<QuestionBankItem> toSave = new ArrayList<>();
        for (var e : batch.entrySet()) {
            if (existing.containsKey(e.getKey())) {
                dupIndex.add(parsedHash.get(e.getKey()));
                dupHash.put(parsedHash.get(e.getKey()), e.getKey());
            } else {
                toSave.add(e.getValue());
            }
        }
        List<QuestionBankItem> saved;
        try {
            saved = toSave.isEmpty() ? List.of() : bank.saveAll(toSave); // 1 transaction cho các câu hợp lệ
        } catch (DataIntegrityViolationException e) {
            throw ApiException.conflict("DUPLICATE", "Có câu vừa được thêm trùng vào kho trong lúc nhập – hãy thử lại");
        }
        Map<String, Integer> idByHash = new HashMap<>(existing);
        for (QuestionBankItem it : saved) idByHash.put(it.getContentHash(), it.getId());
        List<ImportDuplicate> dups = new ArrayList<>();
        Collections.sort(dupIndex);
        for (int i : dupIndex) dups.add(new ImportDuplicate(i, idByHash.get(dupHash.get(i))));
        audit.log(user.id(), null, "QBANK_IMPORT", "created=" + saved.size() + ", duplicates=" + dups.size()
                + ", errors=" + errors.size());
        return new ImportResult(saved.size(), dups, errors);
    }

    // ------------------------------------------------------------------ ma trận đề (21.8, 21.9)

    /** Câu ứng viên rút gọn (không tải content). */
    public record Cand(int id, Integer ownerId, String topic, String difficulty, boolean shared) {}

    /** Kết quả kiểm 1 ma trận: từng dòng + câu ứng viên của dòng (id tăng dần). */
    public record Eval(List<MatrixRowCheck> rows, List<List<Integer>> candidates, int totalQuestions, boolean ok) {}

    public MatrixCheckResult matrixCheck(MatrixCheckRequest body, AuthUser user) {
        List<MatrixRow> matrix = body == null ? null : body.matrix();
        requireMatrixSize(matrix);
        Eval ev = evaluate(matrix, candidates(user));
        // tổng điểm: dòng có points → count × points; không → count × điểm trung bình các câu ứng viên
        Set<Integer> need = new HashSet<>();
        for (int i = 0; i < matrix.size(); i++) if (matrix.get(i).points() == null) need.addAll(ev.candidates().get(i));
        Map<Integer, Double> pts = new HashMap<>();
        if (!need.isEmpty()) bank.findAllById(need).forEach(it -> pts.put(it.getId(), ExamValidator.pointsOf(it.getContent())));
        double total = 0;
        for (int i = 0; i < matrix.size(); i++) {
            MatrixRow r = matrix.get(i);
            MatrixRowCheck rc = ev.rows().get(i);
            if (r.count() == null || r.count() < 1) continue;
            if (r.points() != null) {
                total += r.count() * r.points();
            } else if (rc.available() > 0) {
                double avg = ev.candidates().get(i).stream().mapToDouble(id -> pts.getOrDefault(id, 1.0)).average().orElse(1.0);
                total += r.count() * avg;
            }
        }
        return new MatrixCheckResult(ev.rows(), ev.totalQuestions(), Math.round(total * 100) / 100.0, ev.ok());
    }

    /** 21.8 – snapshot câu vào exam_data rồi tạo ca DRAFT bằng đường tạo chung ({@link ExamService#createValidated}). */
    public CreatedExam createExam(FromBankRequest req, AuthUser user) {
        if (req == null) throw ApiException.badRequest("Thiếu body");
        ExamValidator.validateHeader(req.title(), req.durationMinutes());
        String mode = req.mode() == null ? "" : req.mode().trim().toUpperCase(Locale.ROOT);
        if (!mode.equals("PER_MACHINE") && !mode.equals("VARIANTS")) {
            throw ApiException.badRequest("mode phải là PER_MACHINE hoặc VARIANTS");
        }
        Integer k = req.variantCount();
        if (mode.equals("VARIANTS") && (k == null || k < SeatVariants.MIN_COUNT || k > SeatVariants.MAX_COUNT)) {
            throw ApiException.badRequest("Số mã đề phải từ " + SeatVariants.MIN_COUNT + " đến " + SeatVariants.MAX_COUNT);
        }
        List<MatrixRow> matrix = req.matrix();
        requireMatrixSize(matrix);
        Eval ev = evaluate(matrix, candidates(user));
        for (MatrixRowCheck rc : ev.rows()) if (!rc.ok()) throw ApiException.badRequest(rc.message());
        if (ev.totalQuestions() > ExamValidator.MAX_QUESTIONS) {
            throw ApiException.badRequest("Mỗi máy tối đa " + ExamValidator.MAX_QUESTIONS + " câu (ma trận đang có "
                    + ev.totalQuestions() + ")");
        }
        int pool = ev.candidates().stream().mapToInt(List::size).sum();
        if (pool > ExamValidator.MAX_POOL) {
            throw ApiException.badRequest("Ma trận cần " + pool + " câu ứng viên – tối đa " + ExamValidator.MAX_POOL
                    + " câu mỗi đề; hãy thu hẹp chủ đề / độ khó");
        }
        Set<Integer> all = new HashSet<>();
        ev.candidates().forEach(all::addAll);
        Map<Integer, QuestionBankItem> items = new HashMap<>();
        bank.findByIdIn(all).forEach(it -> items.put(it.getId(), it));
        ObjectNode data = buildExamData(matrix, ev.candidates(), items, mode, k);
        String extra = "source=BANK, mode=" + mode + (mode.equals("VARIANTS") ? ", variants=" + k : "")
                + ", questions=" + ev.totalQuestions();
        return exams.createValidated(req.roomId(), req.title(), req.durationMinutes(), data, user, extra);
    }

    static ObjectNode buildExamData(List<MatrixRow> matrix, List<List<Integer>> candidates,
                                    Map<Integer, QuestionBankItem> items, String mode, Integer k) {
        JsonNodeFactory f = JsonNodeFactory.instance;
        ObjectNode data = f.objectNode();
        ArrayNode questions = data.putArray("questions");
        ArrayNode sections = data.putArray("sections");
        int next = 1;
        for (int i = 0; i < matrix.size(); i++) {
            MatrixRow r = matrix.get(i);
            ObjectNode sec = sections.addObject();
            String suffix = " · " + diffLabel(r.difficulty());
            String t = r.topic().trim();
            if (t.length() + suffix.length() > 100) t = t.substring(0, 100 - suffix.length());
            sec.put("name", t + suffix);
            sec.put("pick", r.count());
            if (r.points() != null) sec.put("points", r.points());
            ArrayNode ids = sec.putArray("questionIds");
            for (int bankId : candidates.get(i)) {
                QuestionBankItem it = items.get(bankId);
                if (it == null) continue; // vừa bị xóa
                ObjectNode q = f.objectNode();
                q.put("id", next);
                q.setAll((ObjectNode) it.getContent().deepCopy());
                if (r.points() != null) q.put("points", r.points()); // điểm của dòng ghi đè điểm từng câu
                q.put("bankId", it.getId());
                q.put("topic", it.getTopic());
                q.put("difficulty", it.getDifficulty());
                questions.add(q);
                ids.add(next++);
            }
        }
        if ("VARIANTS".equals(mode)) {
            ObjectNode v = data.putObject("variants");
            v.put("count", k);
            v.put("assignment", "SEAT");
        }
        ObjectNode src = data.putObject("source");
        src.put("type", "BANK");
        ArrayNode m = src.putArray("matrix");
        for (MatrixRow r : matrix) {
            ObjectNode o = m.addObject();
            o.put("topic", r.topic().trim());
            if (r.difficulty() == null) o.putNull("difficulty"); else o.put("difficulty", r.difficulty());
            o.put("count", r.count());
            if (r.points() == null) o.putNull("points"); else o.put("points", r.points());
        }
        return data;
    }

    /**
     * Hàm thuần: kiểm từng dòng ma trận với các câu nhìn thấy. Thứ tự lỗi mỗi dòng: chủ đề / độ khó / số câu / điểm /
     * trùng phạm vi với dòng trước / thiếu câu. Khớp chủ đề: so chính xác sau trim, không phân biệt hoa thường.
     */
    public static Eval evaluate(List<MatrixRow> matrix, List<Cand> visible) {
        List<MatrixRowCheck> rows = new ArrayList<>();
        List<List<Integer>> cands = new ArrayList<>();
        int total = 0;
        boolean ok = true;
        for (int i = 0; i < matrix.size(); i++) {
            MatrixRow r = matrix.get(i);
            String err = null;
            List<Integer> ids = new ArrayList<>();
            String topic = r == null || r.topic() == null ? "" : r.topic().trim();
            if (r == null) {
                err = "Dòng " + (i + 1) + ": dòng trống";
            } else if (topic.isEmpty() || topic.length() > ExamValidator.MAX_TOPIC) {
                err = "Dòng " + (i + 1) + ": chưa chọn chủ đề";
            } else if (r.difficulty() != null && !DIFF.contains(r.difficulty())) {
                err = "Dòng " + (i + 1) + ": độ khó phải là EASY, MEDIUM, HARD hoặc để trống (mọi độ khó)";
            }
            if (err == null) {
                String k = key(topic);
                for (Cand c : visible) {
                    if (k.equals(key(c.topic())) && (r.difficulty() == null || r.difficulty().equals(c.difficulty()))) ids.add(c.id());
                }
                Collections.sort(ids);
                if (r.count() == null || r.count() < 1 || r.count() > ExamValidator.MAX_QUESTIONS) {
                    err = "Dòng " + (i + 1) + ": số câu phải từ 1 đến " + ExamValidator.MAX_QUESTIONS;
                } else if (r.points() != null && (r.points() < 0.25 || r.points() > 100)) {
                    err = "Dòng " + (i + 1) + ": điểm mỗi câu phải từ 0.25 đến 100";
                } else {
                    for (int j = 0; j < i && err == null; j++) {
                        MatrixRow o = matrix.get(j);
                        if (o == null || o.topic() == null || !key(o.topic().trim()).equals(k)) continue;
                        if (o.difficulty() == null || r.difficulty() == null || o.difficulty().equals(r.difficulty())) {
                            err = "Dòng " + (i + 1) + " trùng phạm vi với dòng " + (j + 1);
                        }
                    }
                    if (err == null && ids.size() < r.count()) {
                        err = "Dòng " + (i + 1) + " (" + topic + " · " + diffLabel(r.difficulty()) + "): cần " + r.count()
                                + " câu, kho chỉ có " + ids.size();
                    }
                }
                if (r.count() != null && r.count() > 0) total += r.count();
            }
            rows.add(new MatrixRowCheck(i, ids.size(), err == null, err));
            cands.add(ids);
            if (err != null) ok = false;
        }
        if (total > ExamValidator.MAX_QUESTIONS) ok = false;
        return new Eval(rows, cands, total, ok);
    }

    static String diffLabel(String d) {
        if (d == null) return "Mọi độ khó";
        return switch (d) {
            case "EASY" -> "Dễ";
            case "MEDIUM" -> "Trung bình";
            default -> "Khó";
        };
    }

    private static void requireMatrixSize(List<MatrixRow> matrix) {
        if (matrix == null || matrix.isEmpty() || matrix.size() > MAX_MATRIX_ROWS) {
            throw ApiException.badRequest("Ma trận đề phải có từ 1 đến " + MAX_MATRIX_ROWS + " dòng");
        }
    }

    /** Câu người tạo đề dùng được: của mình + dùng chung (kể cả ADMIN – nhưng ADMIN bị chặn ở controller). */
    private List<Cand> candidates(AuthUser user) {
        List<Cand> out = new ArrayList<>();
        for (QuestionBankRepository.Brief b : bank.findVisibleBrief(user.id(), false)) {
            out.add(new Cand(b.getId(), b.getOwnerId(), b.getTopic(), b.getDifficulty(), b.isShared()));
        }
        return out;
    }

    // ------------------------------------------------------------------ tiện ích

    /** Câu hỏi của chính mình; không tồn tại → 404; của người khác → 403 FORBIDDEN. */
    QuestionBankItem owned(Integer id, AuthUser user) {
        QuestionBankItem it = bank.findById(id).orElseThrow(() -> ApiException.notFound("Không tìm thấy câu hỏi #" + id));
        if (!Objects.equals(it.getOwnerId(), user.id())) throw ApiException.forbidden(OWNER_ONLY);
        return it;
    }

    private QuestionBankItem saveUnique(QuestionBankItem it, Integer ownerId) {
        try {
            return bank.saveAndFlush(it);
        } catch (DataIntegrityViolationException e) {
            Integer other = bank.findFirstByOwnerIdAndContentHash(ownerId, it.getContentHash())
                    .map(QuestionBankItem::getId).orElse(null);
            throw duplicate(other);
        }
    }

    static ApiException duplicate(Integer existingId) {
        return new ApiException(HttpStatus.CONFLICT, "DUPLICATE", "Câu hỏi này đã có trong kho của bạn"
                + (existingId == null ? "" : " (#" + existingId + ")"));
    }

    private static String scope(String s) {
        String v = s == null || s.isBlank() ? "all" : s.trim().toLowerCase(Locale.ROOT);
        if (!v.equals("all") && !v.equals("mine") && !v.equals("shared")) throw ApiException.badRequest("scope phải là mine, shared hoặc all");
        return v;
    }

    /** mine = của mình; shared = dùng chung của người khác (ADMIN: mọi câu dùng chung); all = mọi câu nhìn thấy. */
    static boolean inScope(String scope, AuthUser user, Integer ownerId, boolean shared) {
        boolean mine = Objects.equals(ownerId, user.id());
        return switch (scope) {
            case "mine" -> mine;
            case "shared" -> shared && !mine;
            default -> user.isAdmin() || mine || shared;
        };
    }

    private static String optEnum(String v, List<String> allowed, String name) {
        if (v == null || v.isBlank()) return null;
        String u = v.trim().toUpperCase(Locale.ROOT);
        if (!allowed.contains(u)) throw ApiException.badRequest(name + " không hợp lệ: " + v);
        return u;
    }

    static String topic(String t) {
        String v = t == null ? "" : t.trim().replaceAll("\\s+", " ");
        if (v.isEmpty() || v.length() > ExamValidator.MAX_TOPIC) {
            throw ApiException.badRequest("Chủ đề phải dài 1–" + ExamValidator.MAX_TOPIC + " ký tự");
        }
        return v;
    }

    static String difficulty(String d) {
        String v = d == null ? "" : d.trim().toUpperCase(Locale.ROOT);
        if (!DIFF.contains(v)) throw ApiException.badRequest("Độ khó phải là EASY, MEDIUM hoặc HARD");
        return v;
    }

    /** Khóa so khớp chủ đề: trim + gộp khoảng trắng + chữ thường. */
    static String key(String topic) {
        return topic == null ? "" : topic.trim().replaceAll("\\s+", " ").toLowerCase(Locale.ROOT);
    }

    /** Kiểm 1 câu bằng quy tắc câu v1.9 (bỏ id / bankId / topic / difficulty) → bản sạch KHÔNG có id. */
    static ObjectNode cleanContent(JsonNode content) {
        if (content == null || !content.isObject()) throw ApiException.badRequest("Thiếu nội dung câu hỏi (content)");
        ObjectNode q = JsonNodeFactory.instance.objectNode();
        q.put("id", 1);
        content.fields().forEachRemaining(e -> {
            if (!Set.of("id", "bankId", "topic", "difficulty").contains(e.getKey())) q.set(e.getKey(), e.getValue());
        });
        ObjectNode wrap = JsonNodeFactory.instance.objectNode();
        wrap.putArray("questions").add(q);
        ObjectNode clean;
        try {
            clean = ExamValidator.validateExamData(wrap);
        } catch (ApiException e) {
            String m = e.getMessage() == null ? "" : e.getMessage().replaceFirst("^Câu thứ 1: ", "");
            throw ApiException.badRequest(m.isEmpty() ? "Câu hỏi không hợp lệ" : Character.toUpperCase(m.charAt(0)) + m.substring(1));
        }
        ObjectNode out = (ObjectNode) clean.get("questions").get(0);
        out.remove("id");
        return out;
    }

    /** sha256(type \u0001 câu hỏi chuẩn hóa \u0001 phương án chuẩn hóa…) – chuẩn hóa: bỏ "A. ", gộp khoảng trắng, chữ thường. */
    public static String contentHash(String type, JsonNode content) {
        StringBuilder sb = new StringBuilder(type == null ? "SINGLE" : type);
        sb.append('\u0001').append(norm(content.path("question").asText()));
        for (JsonNode o : content.path("options")) {
            sb.append('\u0001').append(norm(LETTER_PREFIX.matcher(o.asText().trim()).replaceFirst("")));
        }
        try {
            byte[] d = MessageDigest.getInstance("SHA-256").digest(sb.toString().getBytes(StandardCharsets.UTF_8));
            return HexFormat.of().formatHex(d);
        } catch (NoSuchAlgorithmException e) {
            throw new IllegalStateException(e);
        }
    }

    private static String norm(String s) {
        return s == null ? "" : s.trim().replaceAll("\\s+", " ").toLowerCase(Locale.ROOT);
    }

    private static boolean matches(JsonNode content, String needle) {
        if (content.path("question").asText().toLowerCase(Locale.ROOT).contains(needle)) return true;
        for (JsonNode o : content.path("options")) if (o.asText().toLowerCase(Locale.ROOT).contains(needle)) return true;
        return false;
    }

    static Double correctRate(QuestionBankItem it) {
        return it.getAttempts() == 0 ? null : Math.round(it.getCorrectCount() * 100.0 / it.getAttempts()) / 100.0;
    }

    /** null khi attempts &lt; 10; tỉ lệ đúng ≥ 0.7 → EASY, ≥ 0.4 → MEDIUM, còn lại HARD. */
    public static String actualDifficulty(int attempts, int correct) {
        if (attempts < MIN_ATTEMPTS) return null;
        double r = (double) correct / attempts;
        return r >= 0.7 ? "EASY" : r >= 0.4 ? "MEDIUM" : "HARD";
    }

    static boolean mismatch(QuestionBankItem it) {
        String a = actualDifficulty(it.getAttempts(), it.getCorrectCount());
        return a != null && !a.equals(it.getDifficulty());
    }

    private Map<Integer, String> ownerNames(Collection<QuestionBankItem> items) {
        Set<Integer> ids = new HashSet<>();
        items.forEach(i -> { if (i.getOwnerId() != null) ids.add(i.getOwnerId()); });
        Map<Integer, String> out = new HashMap<>();
        if (!ids.isEmpty()) for (User u : users.findAllById(ids)) out.put(u.getId(), u.getUsername());
        return out;
    }

    static QuestionDto toDto(QuestionBankItem it, AuthUser user, Map<Integer, String> names) {
        String actual = actualDifficulty(it.getAttempts(), it.getCorrectCount());
        return new QuestionDto(it.getId(), it.getOwnerId(), it.getOwnerId() == null ? null : names.get(it.getOwnerId()),
                Objects.equals(it.getOwnerId(), user.id()), it.getTopic(), it.getDifficulty(), it.getType(), it.isShared(),
                it.getContent(), it.getTimesUsed(), it.getAttempts(), correctRate(it), actual,
                actual != null && !actual.equals(it.getDifficulty()), it.getCreatedAt(), it.getUpdatedAt());
    }

    private static Collator collator() {
        Collator c = Collator.getInstance(Locale.forLanguageTag("vi"));
        c.setStrength(Collator.SECONDARY);
        return c;
    }
}
