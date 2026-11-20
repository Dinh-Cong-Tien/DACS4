package vn.edu.vku.labmaster.controller;

import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.*;
import vn.edu.vku.labmaster.dto.ExamDtos.*;
import vn.edu.vku.labmaster.security.AuthUser;
import vn.edu.vku.labmaster.security.RoomAccessService;
import vn.edu.vku.labmaster.service.ExamService;

import java.util.List;

@RestController
@RequestMapping("/api/v1/exams")
public class ExamController {

    private final ExamService exams;
    private final RoomAccessService access;

    public ExamController(ExamService exams, RoomAccessService access) {
        this.exams = exams;
        this.access = access;
    }

    @PostMapping
    public ResponseEntity<CreatedExam> create(@RequestBody CreateExamRequest req, @AuthenticationPrincipal AuthUser user) {
        // v1.5: phòng tồn tại mà không được phân công → 403 (phòng không tồn tại → ExamService trả 400 như cũ)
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
        access.requireExam(user, id);
        return exams.start(id, user);
    }

    @PostMapping("/{id}/end")
    public ResponseEntity<Void> end(@PathVariable Integer id, @AuthenticationPrincipal AuthUser user) {
        access.requireExam(user, id);
        exams.end(id, user);
        return ResponseEntity.accepted().build();
    }

    @GetMapping("/{id}/results")
    public ExamResults results(@PathVariable Integer id, @AuthenticationPrincipal AuthUser user) {
        access.requireExam(user, id);
        return exams.results(id);
    }
}
