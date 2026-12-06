package vn.edu.vku.labmaster.controller;

import jakarta.servlet.http.HttpServletResponse;
import org.springframework.core.io.FileSystemResource;
import org.springframework.core.io.Resource;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.multipart.MultipartFile;
import vn.edu.vku.labmaster.dto.WorkspaceDtos.*;
import vn.edu.vku.labmaster.security.AuthUser;
import vn.edu.vku.labmaster.security.RoomAccessService;
import vn.edu.vku.labmaster.service.WorkspaceService;

import java.io.IOException;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;
import java.util.List;

/** v1.10 – Bài tập thực hành: phát & thu bài (docs/03 Mục 15.1–15.5). Mọi thao tác kiểm phân công phòng. */
@RestController
@RequestMapping("/api/v1/workspaces")
public class WorkspaceController {

    private final WorkspaceService workspaces;
    private final RoomAccessService access;

    public WorkspaceController(WorkspaceService workspaces, RoomAccessService access) {
        this.workspaces = workspaces;
        this.access = access;
    }

    /** 15.1 – multipart: roomId, title, durationMinutes + (archive | files[]). */
    @PostMapping(consumes = MediaType.MULTIPART_FORM_DATA_VALUE)
    public ResponseEntity<CreatedWorkspace> create(@RequestParam Integer roomId,
                                                   @RequestParam String title,
                                                   @RequestParam Integer durationMinutes,
                                                   @RequestParam(required = false) MultipartFile archive,
                                                   @RequestParam(required = false) List<MultipartFile> files,
                                                   @AuthenticationPrincipal AuthUser user) {
        // Phòng không tồn tại → service trả 400; tồn tại mà không được phân công → 403 (như ca thi)
        RoomAccessService.requireTeaching(user); // v1.14 TEACHING: ADMIN chỉ đọc
        access.checkRoomIfExists(user, roomId);
        return ResponseEntity.status(HttpStatus.CREATED)
                .body(workspaces.create(roomId, title, durationMinutes, archive, files, user));
    }

    @GetMapping
    public List<WorkspaceSummary> list(@RequestParam(required = false) Integer roomId,
                                       @AuthenticationPrincipal AuthUser user) {
        return workspaces.list(roomId, access.accessibleRoomIds(user));
    }

    @GetMapping("/{id}")
    public WorkspaceDetail detail(@PathVariable Integer id, @AuthenticationPrincipal AuthUser user) {
        access.requireWorkspace(user, id);
        return workspaces.detail(id);
    }

    @PostMapping("/{id}/start")
    public DispatchResult start(@PathVariable Integer id, @AuthenticationPrincipal AuthUser user) {
        RoomAccessService.requireTeaching(user); // v1.14 TEACHING: ADMIN chỉ đọc
        access.requireWorkspace(user, id);
        return workspaces.start(id, user);
    }

    @PostMapping("/{id}/extend")
    public WorkspaceDetail extend(@PathVariable Integer id, @RequestBody(required = false) ExtendRequest req,
                                  @AuthenticationPrincipal AuthUser user) {
        RoomAccessService.requireTeaching(user); // v1.14 TEACHING: ADMIN chỉ đọc
        access.requireWorkspace(user, id);
        return workspaces.extend(id, req == null ? null : req.minutes(), user);
    }

    @PostMapping("/{id}/collect")
    public DispatchResult collect(@PathVariable Integer id, @RequestBody(required = false) CollectRequest req,
                                  @AuthenticationPrincipal AuthUser user) {
        RoomAccessService.requireTeaching(user); // v1.14 TEACHING: ADMIN chỉ đọc
        access.requireWorkspace(user, id);
        return workspaces.collect(id, req == null ? null : req.computerIds(), user);
    }

    @PostMapping("/{id}/close")
    public WorkspaceDetail close(@PathVariable Integer id, @AuthenticationPrincipal AuthUser user) {
        RoomAccessService.requireTeaching(user); // v1.14 TEACHING: ADMIN chỉ đọc
        access.requireWorkspace(user, id);
        return workspaces.close(id, user);
    }

    @DeleteMapping("/{id}")
    public ResponseEntity<Void> delete(@PathVariable Integer id, @AuthenticationPrincipal AuthUser user) {
        RoomAccessService.requireTeaching(user); // v1.14 TEACHING: ADMIN chỉ đọc
        access.requireWorkspace(user, id);
        workspaces.delete(id, user);
        return ResponseEntity.noContent().build();
    }

    // ------------------------------------------------------------------ 15.5 tải file

    @GetMapping("/{id}/starter")
    public ResponseEntity<Resource> starter(@PathVariable Integer id, @AuthenticationPrincipal AuthUser user) {
        access.requireWorkspace(user, id);
        return file(workspaces.starterFile(id));
    }

    @GetMapping("/{id}/submissions/{computerId}")
    public ResponseEntity<Resource> submission(@PathVariable Integer id, @PathVariable Integer computerId,
                                               @AuthenticationPrincipal AuthUser user) {
        access.requireWorkspace(user, id);
        return file(workspaces.submissionFile(id, computerId));
    }

    /**
     * Zip tổng hợp – ghi thẳng vào response (đồng bộ; không dùng StreamingResponseBody vì lượt dispatch ASYNC không
     * mang JWT qua bộ lọc bảo mật).
     */
    @GetMapping("/{id}/submissions.zip")
    public void submissionsZip(@PathVariable Integer id, @AuthenticationPrincipal AuthUser user,
                               HttpServletResponse res) throws IOException {
        access.requireWorkspace(user, id);
        String name = workspaces.bundleName(id);
        res.setContentType("application/zip");
        res.setHeader(HttpHeaders.CONTENT_DISPOSITION, disposition(name));
        OutputStream out = res.getOutputStream();
        workspaces.writeSubmissionsBundle(id, out);
        out.flush();
    }

    static ResponseEntity<Resource> file(WorkspaceService.FileRef f) {
        return ResponseEntity.ok()
                .contentType(MediaType.parseMediaType("application/zip"))
                .header(HttpHeaders.CONTENT_DISPOSITION, disposition(f.downloadName()))
                .body(new FileSystemResource(f.path()));
    }

    /**
     * {@code attachment; filename="<ASCII>"; filename*=UTF-8''<mã hóa %>} (RFC 6266 / 5987): trình duyệt / Electron
     * dùng filename*, client cũ dùng bản ASCII (bỏ dấu, ký tự lạ → '_').
     */
    static String disposition(String name) {
        String ascii = vn.edu.vku.labmaster.service.WorkspaceArchives.stripDiacritics(name)
                .replaceAll("[^A-Za-z0-9 ._()\\-]", "_");
        if (ascii.isBlank()) ascii = "download.zip";
        return "attachment; filename=\"" + ascii + "\"; filename*=UTF-8''" + rfc5987(name);
    }

    /** Mã hóa % theo RFC 5987 (attr-char giữ nguyên, còn lại %XX của byte UTF-8). */
    static String rfc5987(String s) {
        StringBuilder sb = new StringBuilder();
        for (byte b : s.getBytes(StandardCharsets.UTF_8)) {
            int c = b & 0xFF;
            if ((c >= 'A' && c <= 'Z') || (c >= 'a' && c <= 'z') || (c >= '0' && c <= '9')
                    || "!#$&+-.^_`|~".indexOf(c) >= 0) {
                sb.append((char) c);
            } else {
                sb.append('%').append(Character.toUpperCase(Character.forDigit(c >> 4, 16)))
                        .append(Character.toUpperCase(Character.forDigit(c & 0xF, 16)));
            }
        }
        return sb.toString();
    }
}
