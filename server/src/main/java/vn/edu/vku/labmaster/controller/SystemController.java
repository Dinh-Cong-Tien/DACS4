package vn.edu.vku.labmaster.controller;

import com.fasterxml.jackson.databind.JsonNode;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.*;
import vn.edu.vku.labmaster.security.AuthUser;
import vn.edu.vku.labmaster.service.TerminologyService;

import java.util.Map;

/** v1.7 – cấu hình hệ thống (docs/03 Mục 9): bộ từ hiển thị "Môi trường sử dụng". */
@RestController
@RequestMapping("/api/v1/system")
public class SystemController {

    private final TerminologyService terms;

    public SystemController(TerminologyService terms) {
        this.terms = terms;
    }

    /** Mọi tài khoản đã đăng nhập (Admin App cần để hiển thị). */
    @GetMapping("/terminology")
    public Map<String, Object> get() {
        return terms.current().toMap();
    }

    /** Chỉ ADMIN (kiểm trong service → 403). */
    @PutMapping("/terminology")
    public Map<String, Object> put(@RequestBody JsonNode body, @AuthenticationPrincipal AuthUser user) {
        return terms.update(body, user).toMap();
    }
}
