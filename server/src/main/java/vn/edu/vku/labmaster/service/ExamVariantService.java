package vn.edu.vku.labmaster.service;

import com.fasterxml.jackson.databind.JsonNode;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.stereotype.Service;
import vn.edu.vku.labmaster.config.LabmasterProperties;
import vn.edu.vku.labmaster.dto.ApiException;
import vn.edu.vku.labmaster.dto.ExamDtos.*;
import vn.edu.vku.labmaster.entity.*;
import vn.edu.vku.labmaster.repository.ComputerRepository;
import vn.edu.vku.labmaster.repository.ComputerRoomRepository;
import vn.edu.vku.labmaster.repository.ExamSubmissionRepository;
import vn.edu.vku.labmaster.repository.ExamVariantAssignmentRepository;

import java.util.*;

/**
 * v1.17 – mã đề theo chỗ ngồi + khóa hạt giống (docs/05 Mục 16). Gán ở {@code start} (cùng transaction DRAFT→ACTIVE,
 * trong lock phòng) và gán lười khi phát đề cho máy vào sau (StateRestorer – cũng trong lock phòng). Đã gán thì
 * KHÔNG bao giờ đổi (đổi chỗ / kết nối lại vẫn giữ mã cũ).
 */
@Service
public class ExamVariantService {

    private static final Logger log = LoggerFactory.getLogger(ExamVariantService.class);

    private final ExamVariantAssignmentRepository assignments;
    private final ComputerRepository computers;
    private final ComputerRoomRepository rooms;
    private final ExamSubmissionRepository submissions;
    private final boolean shuffle;

    public ExamVariantService(ExamVariantAssignmentRepository assignments, ComputerRepository computers,
                              ComputerRoomRepository rooms, ExamSubmissionRepository submissions,
                              LabmasterProperties props) {
        this.assignments = assignments;
        this.computers = computers;
        this.rooms = rooms;
        this.submissions = submissions;
        this.shuffle = props.examShuffle();
    }

    // ------------------------------------------------------------------ gán mã đề

    /**
     * Gán cho MỌI máy của phòng chưa có mã đề (chạy trong transaction DRAFT→ACTIVE). Đề không phải chế độ MÃ ĐỀ → rỗng.
     * @return computerId → mã đề của mọi máy đã gán (cũ + mới)
     */
    public Map<Integer, Integer> assignAll(Exam exam) {
        int k = SeatVariants.variantCount(exam.getExamData());
        if (k == 0) return Map.of();
        Map<Integer, Integer> existing = variantsOf(exam);
        List<Computer> room = computers.findByRoomIdOrderByComputerNameAsc(exam.getRoomId());
        Map<Integer, Computer> byId = new HashMap<>();
        List<SeatVariants.Seat> seats = new ArrayList<>();
        for (Computer c : room) {
            byId.put(c.getId(), c);
            seats.add(new SeatVariants.Seat(c.getId(), c.getSeatRow(), c.getSeatCol()));
        }
        Map<Integer, Integer> fresh = SeatVariants.plan(seats, k, existing);
        List<ExamVariantAssignment> rows = new ArrayList<>();
        fresh.forEach((cid, code) -> {
            Computer c = byId.get(cid);
            rows.add(new ExamVariantAssignment(exam.getId(), cid, code, c.getSeatRow(), c.getSeatCol()));
        });
        if (!rows.isEmpty()) assignments.saveAll(rows);
        Map<Integer, Integer> all = new HashMap<>(existing);
        all.putAll(fresh);
        log.info("Ca thi #{}: gán {} mã đề cho {} máy (K = {})", exam.getId(), k, fresh.size(), k);
        return all;
    }

    /** Mã đề của máy; chưa có → gán ngay (máy vào sau). null nếu không phải chế độ MÃ ĐỀ. Gọi trong lock phòng. */
    public Integer ensureVariant(Exam exam, int computerId) {
        int k = SeatVariants.variantCount(exam.getExamData());
        if (k == 0) return null;
        Optional<ExamVariantAssignment> cur = assignments.findByExamIdAndComputerId(exam.getId(), computerId);
        if (cur.isPresent()) return cur.get().getVariantCode();
        Computer c = computers.findById(computerId).orElse(null);
        Short row = c == null ? null : c.getSeatRow();
        Short col = c == null ? null : c.getSeatCol();
        int code;
        if (row != null && col != null) {
            code = SeatVariants.codeFor(row, col, k);
        } else {
            Map<Integer, Integer> counts = new HashMap<>();
            variantsOf(exam).values().forEach(v -> counts.merge(v, 1, Integer::sum));
            code = SeatVariants.leastUsed(counts, k);
        }
        try {
            assignments.saveAndFlush(new ExamVariantAssignment(exam.getId(), computerId, code, row, col));
        } catch (DataIntegrityViolationException e) {
            // đã có dòng (gán đồng thời) → dùng mã đã lưu, không đổi
            return assignments.findByExamIdAndComputerId(exam.getId(), computerId)
                    .map(ExamVariantAssignment::getVariantCode).orElseThrow(() -> e);
        }
        log.info("Ca thi #{}: máy #{} vào sau → mã đề {}", exam.getId(), computerId, code);
        return code;
    }

    /** Chỉ tra (không gán). null nếu chưa gán / không phải chế độ MÃ ĐỀ. */
    public Integer variantOf(Exam exam, int computerId) {
        if (!SeatVariants.isVariants(exam.getExamData())) return null;
        return assignments.findByExamIdAndComputerId(exam.getId(), computerId)
                .map(ExamVariantAssignment::getVariantCode).orElse(null);
    }

    /** computerId → mã đề đã gán (rỗng nếu không phải chế độ MÃ ĐỀ). */
    public Map<Integer, Integer> variantsOf(Exam exam) {
        if (!SeatVariants.isVariants(exam.getExamData())) return Map.of();
        Map<Integer, Integer> out = new HashMap<>();
        for (ExamVariantAssignment a : assignments.findByExamId(exam.getId())) out.put(a.getComputerId(), a.getVariantCode());
        return out;
    }

    // ------------------------------------------------------------------ 21.10 / 21.11

    public ExamVariantsView view(Exam exam) {
        JsonNode data = exam.getExamData();
        int k = SeatVariants.variantCount(data);
        ComputerRoom room = rooms.findById(exam.getRoomId()).orElse(null);
        LayoutSize layout = room == null ? new LayoutSize(0, 0) : new LayoutSize(room.getLayoutRows(), room.getLayoutCols());
        List<VariantAssignmentDto> list = new ArrayList<>();
        boolean planned = false;
        if (k > 0) {
            List<ExamVariantAssignment> rows = assignments.findByExamId(exam.getId());
            if (rows.isEmpty() && exam.getStatus() == ExamStatus.DRAFT) {
                planned = true;
                List<Computer> cs = computers.findByRoomIdOrderByComputerNameAsc(exam.getRoomId());
                Map<Integer, Integer> plan = SeatVariants.plan(cs.stream()
                        .map(c -> new SeatVariants.Seat(c.getId(), c.getSeatRow(), c.getSeatCol())).toList(), k, Map.of());
                for (Computer c : cs) {
                    list.add(new VariantAssignmentDto(c.getId(), c.getComputerName(), plan.get(c.getId()),
                            c.getSeatRow(), c.getSeatCol()));
                }
            } else {
                Map<Integer, String> names = new HashMap<>();
                computers.findAllById(rows.stream().map(ExamVariantAssignment::getComputerId).toList())
                        .forEach(c -> names.put(c.getId(), c.getComputerName()));
                for (ExamVariantAssignment a : rows) {
                    list.add(new VariantAssignmentDto(a.getComputerId(),
                            names.getOrDefault(a.getComputerId(), "#" + a.getComputerId()), a.getVariantCode(),
                            a.getSeatRow(), a.getSeatCol()));
                }
            }
            list.sort(Comparator.comparingInt(VariantAssignmentDto::variantCode)
                    .thenComparing(VariantAssignmentDto::computerName, Comparator.nullsLast(Comparator.naturalOrder())));
        }
        return new ExamVariantsView(SeatVariants.mode(data), k, planned, sections(data), list, layout);
    }

    static List<SectionInfo> sections(JsonNode data) {
        List<SectionInfo> out = new ArrayList<>();
        for (JsonNode s : data.path("sections")) {
            out.add(new SectionInfo(s.path("name").asText(), s.path("pick").asInt(), s.path("questionIds").size()));
        }
        return out;
    }

    /** 21.11 – đề CÓ đáp án đúng như máy / mã đề đó nhận (thứ tự hiển thị, chữ cái hiển thị). */
    public ExamPreview preview(Exam exam, Integer variant, Integer computerId) {
        JsonNode data = exam.getExamData();
        int k = SeatVariants.variantCount(data);
        Integer code = null;
        int seedKey;
        if (k > 0) {
            if (variant != null) {
                if (!SeatVariants.validCode(variant, k)) {
                    throw ApiException.badRequest("Mã đề không hợp lệ – ca này có mã " + SeatVariants.FIRST_CODE + "–"
                            + (SeatVariants.FIRST_CODE + k - 1));
                }
                code = variant;
            } else if (computerId != null) {
                requireMember(exam, computerId);
                code = variantOf(exam, computerId);
                if (code == null) { // chưa bắt đầu / máy chưa nhận đề → mã đề dự kiến
                    Computer c = computers.findById(computerId).orElseThrow();
                    code = SeatVariants.plan(List.of(new SeatVariants.Seat(c.getId(), c.getSeatRow(), c.getSeatCol())),
                            k, variantsOf(exam)).get(c.getId());
                }
            } else {
                throw ApiException.badRequest("Cần tham số variant (mã đề) hoặc computerId");
            }
            seedKey = ExamShuffler.seedKey(data, computerId == null ? 0 : computerId, code);
        } else {
            if (computerId == null) throw ApiException.badRequest("Cần tham số computerId (máy thuộc phòng của ca thi)");
            requireMember(exam, computerId);
            seedKey = ExamShuffler.seedKey(data, computerId, null);
        }
        List<PreviewQuestion> qs = new ArrayList<>();
        int i = 1;
        for (JsonNode q : ExamShuffler.questionsFor(data, exam.getId(), seedKey, shuffle)) {
            String type = ExamValidator.typeOf(q);
            JsonNode answer = "SHORT".equals(type) ? q.path("correctAnswer")
                    : com.fasterxml.jackson.databind.node.TextNode.valueOf(ExamShuffler.toShownSelection(q, exam.getId(),
                    seedKey, q.path("correctAnswer").asText(), shuffle));
            qs.add(new PreviewQuestion(i++, q.path("id").asLong(), type, q.path("question").asText(),
                    ExamShuffler.shownOptions(q, exam.getId(), seedKey, shuffle), answer, ExamValidator.pointsOf(q),
                    text(q, "topic"), text(q, "difficulty"), text(q, "image")));
        }
        return new ExamPreview(code, k > 0 && variant != null ? null : computerId, qs);
    }

    private void requireMember(Exam exam, int computerId) {
        Computer c = computers.findById(computerId)
                .orElseThrow(() -> ApiException.notFound("Không tìm thấy máy #" + computerId));
        boolean member = Objects.equals(c.getRoomId(), exam.getRoomId())
                || submissions.existsByExamIdAndComputerId(exam.getId(), computerId)
                || assignments.findByExamIdAndComputerId(exam.getId(), computerId).isPresent();
        if (!member) throw ApiException.badRequest("Máy " + c.getComputerName() + " không thuộc phòng của ca thi");
    }

    private static String text(JsonNode q, String field) {
        JsonNode n = q.get(field);
        return n != null && n.isTextual() ? n.asText() : null;
    }
}
