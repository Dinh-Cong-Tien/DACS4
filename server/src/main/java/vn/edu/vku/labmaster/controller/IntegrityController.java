package vn.edu.vku.labmaster.controller;

import org.springframework.core.io.FileSystemResource;
import org.springframework.core.io.Resource;
import org.springframework.http.CacheControl;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.*;
import vn.edu.vku.labmaster.dto.IntegrityDtos.*;
import vn.edu.vku.labmaster.entity.Exam;
import vn.edu.vku.labmaster.security.AuthUser;
import vn.edu.vku.labmaster.security.RoomAccessService;
import vn.edu.vku.labmaster.service.EvidenceService;
import vn.edu.vku.labmaster.service.IntegrityService;

import java.nio.file.Path;
import java.util.concurrent.TimeUnit;

/**
 * v1.15 – chống gian lận: điểm rủi ro + bằng chứng + xem xét (docs/03 Mục 19). Đọc = ROOM (ADMIN xem được hết, kể cả
 * ảnh); ghi = TEACHING (+ ROOM): {@code requireTeaching} chạy ĐẦU TIÊN, trước kiểm phòng (TeachingGuardTest).
 */
@RestController
@RequestMapping("/api/v1/exams/{id}")
public class IntegrityController {

    private final IntegrityService integrity;
    private final EvidenceService evidence;
    private final RoomAccessService access;

    public IntegrityController(IntegrityService integrity, EvidenceService evidence, RoomAccessService access) {
        this.integrity = integrity;
        this.evidence = evidence;
        this.access = access;
    }

    /** 19.1 */
    @GetMapping("/integrity")
    public IntegrityOverview overview(@PathVariable Integer id, @AuthenticationPrincipal AuthUser user) {
        Exam exam = access.requireExam(user, id);
        return integrity.overview(exam);
    }

    /** 19.2 */
    @GetMapping("/integrity/{computerId}")
    public IntegrityDetail detail(@PathVariable Integer id, @PathVariable Integer computerId,
                                  @AuthenticationPrincipal AuthUser user) {
        Exam exam = access.requireExam(user, id);
        return integrity.detail(exam, computerId);
    }

    /** 19.3 */
    @GetMapping("/evidence/{evidenceId}/image")
    public ResponseEntity<Resource> image(@PathVariable Integer id, @PathVariable Long evidenceId,
                                          @AuthenticationPrincipal AuthUser user) {
        access.requireExam(user, id);
        Path p = evidence.imagePath(id, evidenceId);
        return ResponseEntity.ok()
                .contentType(MediaType.IMAGE_JPEG)
                .cacheControl(CacheControl.maxAge(3600, TimeUnit.SECONDS).cachePrivate())
                .body(new FileSystemResource(p));
    }

    /** 19.4 – TEACHING. */
    @PutMapping("/violations/{violationId}/review")
    public IntegrityStudent review(@PathVariable Integer id, @PathVariable Long violationId,
                                   @RequestBody(required = false) ReviewRequest body,
                                   @AuthenticationPrincipal AuthUser user) {
        RoomAccessService.requireTeaching(user); // v1.14 TEACHING: ADMIN chỉ đọc
        Exam exam = access.requireExam(user, id);
        return integrity.review(exam, violationId, body, user);
    }

    /** 19.5 – TEACHING. */
    @PutMapping("/integrity/{computerId}/verdict")
    public IntegrityStudent verdict(@PathVariable Integer id, @PathVariable Integer computerId,
                                    @RequestBody(required = false) VerdictRequest body,
                                    @AuthenticationPrincipal AuthUser user) {
        RoomAccessService.requireTeaching(user); // v1.14 TEACHING: ADMIN chỉ đọc
        Exam exam = access.requireExam(user, id);
        return integrity.verdict(exam, computerId, body, user);
    }

    /** 19.6 – TEACHING. */
    @PostMapping("/evidence/capture")
    public CaptureResult capture(@PathVariable Integer id, @RequestBody(required = false) CaptureRequest body,
                                 @AuthenticationPrincipal AuthUser user) {
        RoomAccessService.requireTeaching(user); // v1.14 TEACHING: ADMIN chỉ đọc
        Exam exam = access.requireExam(user, id);
        return evidence.capture(exam, body, user);
    }
}
