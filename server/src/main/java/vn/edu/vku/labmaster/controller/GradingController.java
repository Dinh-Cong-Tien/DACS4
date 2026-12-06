package vn.edu.vku.labmaster.controller;

import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.*;
import vn.edu.vku.labmaster.dto.GradingDtos.*;
import vn.edu.vku.labmaster.entity.Workspace;
import vn.edu.vku.labmaster.security.AuthUser;
import vn.edu.vku.labmaster.security.RoomAccessService;
import vn.edu.vku.labmaster.service.GradingService;
import vn.edu.vku.labmaster.service.SimilarityService;

/**
 * v1.16 – chấm tự động + phân tích độ giống bài tập Java (docs/03 Mục 20). Đọc = ROOM (ADMIN xem được hết); ghi =
 * TEACHING: {@code requireTeaching} chạy ĐẦU TIÊN, trước kiểm phòng (TeachingGuardTest).
 */
@RestController
@RequestMapping("/api/v1/workspaces/{id}")
public class GradingController {

    private final GradingService grading;
    private final SimilarityService similarity;
    private final RoomAccessService access;

    public GradingController(GradingService grading, SimilarityService similarity, RoomAccessService access) {
        this.grading = grading;
        this.similarity = similarity;
        this.access = access;
    }

    /** 20.1 */
    @GetMapping("/grading")
    public GradingInfo info(@PathVariable Integer id, @AuthenticationPrincipal AuthUser user) {
        Workspace w = access.requireWorkspace(user, id);
        return grading.info(w);
    }

    /** 20.2 – TEACHING. */
    @PutMapping("/grading")
    public GradingInfo putGrading(@PathVariable Integer id, @RequestBody(required = false) GradingUpdate body,
                                  @AuthenticationPrincipal AuthUser user) {
        RoomAccessService.requireTeaching(user); // v1.14 TEACHING: ADMIN chỉ đọc
        Workspace w = access.requireWorkspace(user, id);
        return grading.updateConfig(w, body, user);
    }

    /** 20.3 – TEACHING. Chạy đồng bộ (≤ 60 s), không lưu gì. */
    @PostMapping("/grading/run-solution")
    public RunSolutionResult runSolution(@PathVariable Integer id, @RequestBody(required = false) RunSolutionRequest body,
                                         @AuthenticationPrincipal AuthUser user) {
        RoomAccessService.requireTeaching(user); // v1.14 TEACHING: ADMIN chỉ đọc
        Workspace w = access.requireWorkspace(user, id);
        return grading.runSolution(w, body);
    }

    /** 20.4 */
    @GetMapping("/grades")
    public GradesOverview grades(@PathVariable Integer id, @AuthenticationPrincipal AuthUser user) {
        Workspace w = access.requireWorkspace(user, id);
        return grading.overview(w);
    }

    /** 20.5 */
    @GetMapping("/grades/{computerId}")
    public GradeDetail grade(@PathVariable Integer id, @PathVariable Integer computerId,
                             @AuthenticationPrincipal AuthUser user) {
        Workspace w = access.requireWorkspace(user, id);
        return grading.detail(w, computerId);
    }

    /** 20.6 – TEACHING. */
    @PostMapping("/grades/regrade")
    public RegradeResult regrade(@PathVariable Integer id, @RequestBody(required = false) RegradeRequest body,
                                 @AuthenticationPrincipal AuthUser user) {
        RoomAccessService.requireTeaching(user); // v1.14 TEACHING: ADMIN chỉ đọc
        Workspace w = access.requireWorkspace(user, id);
        return grading.regrade(w, body, user);
    }

    /** 20.7 – TEACHING. */
    @PutMapping("/grades/{computerId}/override")
    public GradeRow override(@PathVariable Integer id, @PathVariable Integer computerId,
                             @RequestBody(required = false) OverrideRequest body, @AuthenticationPrincipal AuthUser user) {
        RoomAccessService.requireTeaching(user); // v1.14 TEACHING: ADMIN chỉ đọc
        Workspace w = access.requireWorkspace(user, id);
        return grading.override(w, computerId, body, user);
    }

    /** 20.8 – TEACHING. */
    @PostMapping("/similarity/analyze")
    public ResponseEntity<AnalyzeResult> analyze(@PathVariable Integer id, @AuthenticationPrincipal AuthUser user) {
        RoomAccessService.requireTeaching(user); // v1.14 TEACHING: ADMIN chỉ đọc
        Workspace w = access.requireWorkspace(user, id);
        return ResponseEntity.status(HttpStatus.ACCEPTED).body(similarity.analyze(w, user));
    }

    /** 20.9 */
    @GetMapping("/similarity")
    public SimilarityOverview similarity(@PathVariable Integer id, @AuthenticationPrincipal AuthUser user) {
        Workspace w = access.requireWorkspace(user, id);
        return similarity.overview(w);
    }

    /** 20.10 */
    @GetMapping("/similarity/{a}/{b}")
    public PairDetail pair(@PathVariable Integer id, @PathVariable Integer a, @PathVariable Integer b,
                           @AuthenticationPrincipal AuthUser user) {
        Workspace w = access.requireWorkspace(user, id);
        return similarity.pairDetail(w, a, b);
    }

    /** 20.11 – TEACHING. */
    @PutMapping("/similarity/{a}/{b}/review")
    public PairDto review(@PathVariable Integer id, @PathVariable Integer a, @PathVariable Integer b,
                          @RequestBody(required = false) ReviewRequest body, @AuthenticationPrincipal AuthUser user) {
        RoomAccessService.requireTeaching(user); // v1.14 TEACHING: ADMIN chỉ đọc
        Workspace w = access.requireWorkspace(user, id);
        return similarity.review(w, a, b, body, user);
    }
}
