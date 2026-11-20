package vn.edu.vku.labmaster.service;

import com.fasterxml.jackson.databind.JsonNode;
import jakarta.annotation.PostConstruct;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Service;
import vn.edu.vku.labmaster.dto.ApiException;
import vn.edu.vku.labmaster.entity.SystemSetting;
import vn.edu.vku.labmaster.repository.SystemSettingRepository;
import vn.edu.vku.labmaster.security.AuthUser;
import vn.edu.vku.labmaster.tcp.ClientSession;
import vn.edu.vku.labmaster.tcp.Json;
import vn.edu.vku.labmaster.tcp.Opcode;
import vn.edu.vku.labmaster.tcp.SessionRegistry;

import java.time.LocalDateTime;
import java.util.Locale;
import java.util.Map;

/**
 * v1.7 – "Môi trường sử dụng": bộ từ hiển thị dùng chung cho Admin App (GET /system/terminology) và mọi máy trạm
 * (HANDSHAKE_RESP.terms + gói 0x0070 SET_TERMS khi đổi). Lưu ở system_settings key 'terminology'. Chỉ ADMIN được đổi.
 */
@Service
public class TerminologyService {

    public static final String KEY = "terminology";
    private static final Logger log = LoggerFactory.getLogger(TerminologyService.class);

    private final SystemSettingRepository settings;
    private final SessionRegistry registry;
    private final AuditService audit;

    public TerminologyService(SystemSettingRepository settings, SessionRegistry registry, AuditService audit) {
        this.settings = settings;
        this.registry = registry;
        this.audit = audit;
    }

    @PostConstruct
    void load() {
        try {
            Terms t = settings.findById(KEY).map(s -> parseStored(s.getValue())).orElse(Terms.GENERAL);
            Terms.setCurrent(t);
            log.info("Môi trường sử dụng: {} ({} / {})", t.preset(), t.manager(), t.user());
        } catch (Exception e) {
            log.warn("Không đọc được bộ từ hiển thị, dùng bộ Chung: {}", e.toString());
            Terms.setCurrent(Terms.GENERAL);
        }
    }

    public Terms current() {
        return Terms.current();
    }

    /**
     * Đổi bộ từ (ADMIN). preset GENERAL / EDUCATION / ENTERPRISE → dùng bộ có sẵn (bỏ qua các trường khác);
     * CUSTOM → 5 trường bắt buộc, 1–40 ký tự, không ký tự điều khiển. Lưu DB, audit, đẩy SET_TERMS tới mọi máy online.
     */
    public Terms update(JsonNode body, AuthUser user) {
        if (!user.isAdmin()) throw ApiException.forbidden("Chỉ quản trị viên được đổi môi trường sử dụng");
        Terms t = validate(body);
        SystemSetting s = settings.findById(KEY).orElseGet(() -> new SystemSetting(KEY));
        s.setValue(Json.MAPPER.valueToTree(t.toMap()));
        s.setUpdatedBy(user.id());
        s.setUpdatedAt(LocalDateTime.now());
        settings.save(s);
        Terms.setCurrent(t);
        audit.log(user.id(), null, "UPDATE_TERMINOLOGY", "preset=" + t.preset() + ", manager=" + t.manager() + ", user=" + t.user());
        int n = 0;
        for (ClientSession cs : registry.all()) {
            if (cs.sendJson(Opcode.SET_TERMS, agentPayload(t))) n++;
        }
        log.info("Đổi môi trường sử dụng → {} ({} / {}), gửi SET_TERMS {} máy", t.preset(), t.manager(), t.user(), n);
        return t;
    }

    /** Payload cho Agent (HANDSHAKE_RESP.terms và 0x0070 SET_TERMS) – docs/01 §3. */
    public static Map<String, Object> agentPayload(Terms t) {
        return t.toMap();
    }

    /** Thuần (unit test): kiểm tra & chuẩn hóa yêu cầu đổi bộ từ. */
    public static Terms validate(JsonNode body) {
        if (body == null || !body.isObject()) throw ApiException.badRequest("Thiếu nội dung");
        String preset = body.path("preset").asText("").trim().toUpperCase(Locale.ROOT);
        Terms p = Terms.preset(preset);
        if (p != null) return p;
        if (!"CUSTOM".equals(preset)) throw ApiException.badRequest("preset phải là GENERAL, EDUCATION, ENTERPRISE hoặc CUSTOM");
        return new Terms("CUSTOM", field(body, "manager"), field(body, "user"), field(body, "session"),
                field(body, "exam"), field(body, "userCode"));
    }

    private static String field(JsonNode body, String name) {
        String v = body.path(name).isTextual() ? body.get(name).asText().strip() : "";
        if (v.isEmpty() || v.length() > Terms.MAX_LEN || v.chars().anyMatch(Character::isISOControl)) {
            throw ApiException.badRequest("Trường " + name + " bắt buộc, tối đa " + Terms.MAX_LEN + " ký tự");
        }
        // lưu chữ thường ở chữ cái đầu (câu tự viết hoa khi cần), giữ nguyên phần còn lại (vd. "mã SV")
        return v.substring(0, 1).toLowerCase(Locale.ROOT) + v.substring(1);
    }

    /** Dòng DB → bộ từ; hỏng / thiếu trường → bộ Chung. */
    static Terms parseStored(JsonNode v) {
        try {
            return validate(v);
        } catch (Exception e) {
            return Terms.GENERAL;
        }
    }
}
