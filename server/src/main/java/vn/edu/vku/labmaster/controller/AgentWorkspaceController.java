package vn.edu.vku.labmaster.controller;

import jakarta.servlet.http.HttpServletRequest;
import org.springframework.core.io.Resource;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;
import vn.edu.vku.labmaster.dto.WorkspaceDtos.SubmitResult;
import vn.edu.vku.labmaster.service.WorkspaceService;

import java.io.IOException;
import java.io.InputStream;

/**
 * v1.10 – endpoint cho Agent (docs/03 Mục 15.6): KHÔNG JWT ({@code permitAll} trong SecurityConfig), xác thực bằng
 * token HMAC của đúng (bài tập, máy) + máy phải đang thuộc phòng của bài. Bài nộp đọc theo luồng, giới hạn 50 MB.
 */
@RestController
@RequestMapping("/api/v1/agent/workspaces")
public class AgentWorkspaceController {

    private final WorkspaceService workspaces;

    public AgentWorkspaceController(WorkspaceService workspaces) {
        this.workspaces = workspaces;
    }

    @GetMapping("/{id}/starter")
    public ResponseEntity<Resource> starter(@PathVariable Integer id, @RequestParam Integer computerId,
                                            @RequestParam String token) {
        return WorkspaceController.file(workspaces.agentStarter(id, computerId, token));
    }

    @PostMapping("/{id}/submission")
    public SubmitResult submit(@PathVariable Integer id, @RequestParam Integer computerId, @RequestParam String token,
                               @RequestHeader(value = "X-Student-Code", required = false) String studentCode,
                               @RequestHeader(value = "X-Student-Name", required = false) String studentName,
                               HttpServletRequest req) throws IOException {
        try (InputStream body = req.getInputStream()) {
            return workspaces.agentSubmit(id, computerId, token, body, req.getContentLengthLong(), studentCode, studentName);
        }
    }
}
