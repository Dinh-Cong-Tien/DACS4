package vn.edu.vku.labmaster.controller;

import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.*;
import vn.edu.vku.labmaster.dto.QuestionBankDtos.*;
import vn.edu.vku.labmaster.security.AuthUser;
import vn.edu.vku.labmaster.security.RoomAccessService;
import vn.edu.vku.labmaster.service.QuestionBankService;

import java.util.List;

/**
 * v1.17 – ngân hàng câu hỏi (docs/03 Mục 21). KHÔNG gắn phòng. Đọc = ANY (TEACHER: câu của mình + dùng chung; ADMIN:
 * mọi câu). Ghi = TEACHING: {@code requireTeaching} chạy ĐẦU TIÊN (ADMIN → 403 thông báo v1.14 – TeachingGuardTest);
 * chỉ người tạo sửa / xóa (service → 403 "Chỉ người tạo được sửa câu hỏi này").
 */
@RestController
@RequestMapping("/api/v1/question-bank")
public class QuestionBankController {

    private final QuestionBankService bank;

    public QuestionBankController(QuestionBankService bank) {
        this.bank = bank;
    }

    /** 21.1 */
    @GetMapping
    public QuestionPage list(@RequestParam(required = false) String scope, @RequestParam(required = false) String topic,
                             @RequestParam(required = false) String difficulty, @RequestParam(required = false) String type,
                             @RequestParam(required = false) String q, @RequestParam(required = false) Boolean mismatch,
                             @RequestParam(required = false) Integer page, @RequestParam(required = false) Integer size,
                             @AuthenticationPrincipal AuthUser user) {
        return bank.list(user, scope, topic, difficulty, type, q, mismatch, page, size);
    }

    /** 21.2 */
    @GetMapping("/topics")
    public List<TopicSummary> topics(@RequestParam(required = false) String scope, @AuthenticationPrincipal AuthUser user) {
        return bank.topics(user, scope);
    }

    /** 21.3 – TEACHING. */
    @PostMapping
    public ResponseEntity<QuestionDto> create(@RequestBody(required = false) QuestionUpsert body,
                                              @AuthenticationPrincipal AuthUser user) {
        RoomAccessService.requireTeaching(user); // v1.14 TEACHING: ADMIN chỉ đọc
        return ResponseEntity.status(HttpStatus.CREATED).body(bank.create(body, user));
    }

    /** 21.4 – TEACHING (chủ câu hỏi). */
    @PutMapping("/{id}")
    public QuestionDto update(@PathVariable Integer id, @RequestBody(required = false) QuestionUpsert body,
                              @AuthenticationPrincipal AuthUser user) {
        RoomAccessService.requireTeaching(user);
        return bank.update(id, body, user);
    }

    /** 21.5 – TEACHING (chủ câu hỏi). */
    @DeleteMapping("/{id}")
    public ResponseEntity<Void> delete(@PathVariable Integer id, @AuthenticationPrincipal AuthUser user) {
        RoomAccessService.requireTeaching(user);
        bank.delete(id, user);
        return ResponseEntity.noContent().build();
    }

    /** 21.6 – TEACHING. */
    @PostMapping("/bulk")
    public BulkResult bulk(@RequestBody(required = false) BulkRequest body, @AuthenticationPrincipal AuthUser user) {
        RoomAccessService.requireTeaching(user);
        return bank.bulk(body, user);
    }

    /** 21.7 – TEACHING. */
    @PostMapping("/import")
    public ImportResult importItems(@RequestBody(required = false) ImportRequest body, @AuthenticationPrincipal AuthUser user) {
        RoomAccessService.requireTeaching(user);
        return bank.importItems(body, user);
    }

    /** 21.9 – TEACHING. */
    @PostMapping("/matrix-check")
    public MatrixCheckResult matrixCheck(@RequestBody(required = false) MatrixCheckRequest body,
                                         @AuthenticationPrincipal AuthUser user) {
        RoomAccessService.requireTeaching(user);
        return bank.matrixCheck(body, user);
    }
}
