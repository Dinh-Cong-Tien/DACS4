package vn.edu.vku.labmaster.controller;

import org.springframework.http.CacheControl;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.*;
import vn.edu.vku.labmaster.dto.ApiException;
import vn.edu.vku.labmaster.security.AuthUser;
import vn.edu.vku.labmaster.service.StaffScreenService;

/**
 * v1.22 – Màn hình máy giảng viên (docs/03 Mục 7.9). Giảng viên gửi ảnh màn hình của chính mình; quản trị viên xem.
 */
@RestController
@RequestMapping("/api/v1")
public class StaffScreenController {

    private final StaffScreenService screens;

    public StaffScreenController(StaffScreenService screens) {
        this.screens = screens;
    }

    /** App giảng viên gửi ảnh JPEG (body thô, ≤ 1 MB). ADMIN gửi → bỏ qua (204). Sai định dạng → 400. */
    @PostMapping(value = "/me/screen", consumes = MediaType.IMAGE_JPEG_VALUE)
    public ResponseEntity<Void> upload(@RequestBody byte[] jpeg,
                                       @RequestHeader(value = "X-Client-Host", required = false) String host,
                                       @AuthenticationPrincipal AuthUser user) {
        if (user == null || user.isAdmin()) return ResponseEntity.noContent().build();
        if (!screens.put(user.id(), jpeg, host)) throw ApiException.badRequest("Ảnh màn hình không hợp lệ (JPEG ≤ 1 MB)");
        return ResponseEntity.noContent().build();
    }

    /** Ảnh mới nhất của tài khoản (ADMIN). Header X-Captured-At (ISO), X-Client-Host. Chưa có → 404 NO_SCREEN. */
    @GetMapping("/users/{id}/screen")
    @PreAuthorize("hasRole('ADMIN')")
    public ResponseEntity<byte[]> latest(@PathVariable Integer id) {
        StaffScreenService.Shot s = screens.latest(id)
                .orElseThrow(() -> new ApiException(HttpStatus.NOT_FOUND, "NO_SCREEN", "Chưa nhận được ảnh màn hình của tài khoản này"));
        ResponseEntity.BodyBuilder b = ResponseEntity.ok()
                .cacheControl(CacheControl.noStore())
                .header("X-Captured-At", s.capturedAt().toString());
        if (s.host() != null) b.header("X-Client-Host", s.host());
        return b.contentType(MediaType.IMAGE_JPEG).body(s.jpeg());
    }
}
