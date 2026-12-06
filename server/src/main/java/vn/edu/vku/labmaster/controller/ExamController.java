package vn.edu.vku.labmaster.controller;

import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.*;
import vn.edu.vku.labmaster.dto.ExamDtos.*;
import vn.edu.vku.labmaster.security.AuthUser;
import vn.edu.vku.labmaster.security.RoomAccessService;
import vn.edu.vku.labmaster.entity.Exam;
import vn.edu.vku.labmaster.service.ExamService;
import vn.edu.vku.labmaster.service.ExamVariantService;
import vn.edu.vku.labmaster.service.QuestionBankService;

import java.util.List;

@RestController
@RequestMapping("/api/v1/exams")
public class ExamController {

    private final ExamService exams;
    private final RoomAccessService access;
    private final QuestionBankService bank;
    private final ExamVariantService variants;

    public ExamController(ExamService exams, RoomAccessService access, QuestionBankService bank,
                          ExamVariantService variants) {
        this.exams = exams;
        this.access = access;
        this.bank = bank;
        this.variants = variants;
    }

    /** v1.17 – 21.8 tạo ca thi từ ngân hàng câu hỏi: ROOM(body.roomId) + TEACHING. */
    @PostMapping("/from-bank")
    public ResponseEntity<CreatedExam> createFromBank(@RequestBody(required = false) FromBankRequest req,
                                                      @AuthenticationPrincipal AuthUser user) {
        RoomAccessService.requireTeaching(user); // v1.14 TEACHING: ADMIN chỉ đọc
        if (req != null) access.checkRoomIfExists(user, req.roomId());
        return ResponseEntity.status(HttpStatus.CREATED).body(bank.createExam(req, user));
    }

    /** v1.17 – 21.10 cách phát đề + mã đề từng máy (trước khi bắt đầu: dự kiến, planned = true). */
    @GetMapping("/{id}/variants")
    public ExamVariantsView variants(@PathVariable Integer id, @AuthenticationPrincipal AuthUser user) {
        Exam e = access.requireExam(user, id);
        return variants.view(e);
    }

    /** v1.17 – 21.11 xem đề CÓ đáp án đúng như máy / mã đề nhận. */
    @GetMapping("/{id}/preview")
    public ExamPreview preview(@PathVariable Integer id, @RequestParam(required = false) Integer variant,
                               @RequestParam(required = false) Integer computerId, @AuthenticationPrincipal AuthUser user) {
        Exam e = access.requireExam(user, id);
        return variants.preview(e, variant, computerId);
    }

    @PostMapping
    public ResponseEntity<CreatedExam> create(@RequestBody CreateExamRequest req, @AuthenticationPrincipal AuthUser user) {
        // v1.5: phòng tồn tại mà không được phân công → 403 (phòng không tồn tại → ExamService trả 400 như cũ)
        RoomAccessService.requireTeaching(user); // v1.14 TEACHING: ADMIN chỉ đọc
        if (req != null) access.checkRoomIfExists(user, req.roomId());
        return ResponseEntity.status(HttpStatus.CREATED).body(exams.create(req, user));
    }

    @GetMapping
    public List<ExamSummary> list(@RequestParam(required = false) Integer roomId,
                                  @RequestParam(required = false) String status,
                                  @AuthenticationPrincipal AuthUser user) {
        return exams.list(roomId, status, access.accessibleRoomIds(user)); // v1.5: chỉ ca thi của phòng được phân công
    }

    @GetMapping("/{id}")
    public ExamDetail detail(@PathVariable Integer id, @AuthenticationPrincipal AuthUser user) {
        access.requireExam(user, id);
        return exams.detail(id);
    }

    @PostMapping("/{id}/start")
    public StartResult start(@PathVariable Integer id, @AuthenticationPrincipal AuthUser user) {
        RoomAccessService.requireTeaching(user); // v1.14 TEACHING: ADMIN chỉ đọc
        access.requireExam(user, id);
        return exams.start(id, user);
    }

    @PostMapping("/{id}/end")
    public ResponseEntity<Void> end(@PathVariable Integer id, @AuthenticationPrincipal AuthUser user) {
        RoomAccessService.requireTeaching(user); // v1.14 TEACHING: ADMIN chỉ đọc
        access.requireExam(user, id);
        exams.end(id, user);
        return ResponseEntity.accepted().build();
    }

    @GetMapping("/{id}/results")
    public ExamResults results(@PathVariable Integer id, @AuthenticationPrincipal AuthUser user) {
        access.requireExam(user, id);
        return exams.results(id);
    }

    @GetMapping("/{id}/analytics")
    public ExamAnalytics analytics(@PathVariable Integer id, @AuthenticationPrincipal AuthUser user) {
        access.requireExam(user, id);
        return exams.analytics(id);
    }
}
