package vn.edu.vku.labmaster.controller;

import org.springframework.core.io.FileSystemResource;
import org.springframework.core.io.Resource;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.multipart.MultipartFile;
import vn.edu.vku.labmaster.security.AuthUser;
import vn.edu.vku.labmaster.service.ClassroomActionService;
import vn.edu.vku.labmaster.service.ClassroomActionService.ActionResult;
import vn.edu.vku.labmaster.service.ClassroomActionService.FileResult;
import vn.edu.vku.labmaster.service.WorkspaceService;

import java.io.IOException;
import java.util.List;

/**
 * v1.19 – docs/03 Mục 22: chạy chương trình / mở trang web và gửi file tới các máy đã chọn (ROOM – ADMIN và giảng
 * viên được phân công), cùng endpoint tải file cho Agent (không JWT, token HMAC).
 */
@RestController
public class ClassroomActionController {

    private final ClassroomActionService actions;

    public ClassroomActionController(ClassroomActionService actions) {
        this.actions = actions;
    }

    public record LaunchRequest(List<Integer> targetComputerIds, String kind, String target, String arguments) {}

    /** 22.1 – {@code {launchId, dispatched, skippedOffline, skippedInExam}}. */
    @PostMapping("/api/v1/computers/launch")
    public ActionResult launch(@RequestBody LaunchRequest req, @AuthenticationPrincipal AuthUser user) {
        if (req == null) throw vn.edu.vku.labmaster.dto.ApiException.badRequest("Thiếu nội dung yêu cầu");
        ActionResult r = actions.launch(req.targetComputerIds(), req.kind(), req.target(), req.arguments(), user);
        return r;
    }

    /** 22.2 – multipart: {@code file} + {@code targetComputerIds} (lặp lại hoặc "1,2,3"). */
    @PostMapping(value = "/api/v1/computers/files", consumes = MediaType.MULTIPART_FORM_DATA_VALUE)
    public FileResult sendFile(@RequestParam("file") MultipartFile file,
                               @RequestParam("targetComputerIds") List<Integer> targetComputerIds,
                               @AuthenticationPrincipal AuthUser user) throws IOException {
        return actions.sendFile(targetComputerIds, file, user);
    }

    /** 22.3 – Agent tải file (permitAll trong SecurityConfig; kiểm token trong service). */
    @GetMapping("/api/v1/agent/files/{transferId}")
    public ResponseEntity<Resource> agentFile(@PathVariable String transferId, @RequestParam Integer computerId,
                                              @RequestParam String token) {
        WorkspaceService.FileRef f = actions.agentDownload(transferId, computerId, token);
        return ResponseEntity.ok()
                .contentType(MediaType.APPLICATION_OCTET_STREAM)
                .header(HttpHeaders.CONTENT_DISPOSITION, WorkspaceController.disposition(f.downloadName()))
                .body(new FileSystemResource(f.path()));
    }
}
