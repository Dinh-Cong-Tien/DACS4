package vn.edu.vku.labmaster.dto;

import java.time.LocalDateTime;
import java.time.temporal.ChronoUnit;
import java.util.LinkedHashMap;
import java.util.Map;

/** Định dạng lỗi chuẩn (docs/03 Mục 0). */
public final class ErrorBody {

    private ErrorBody() {}

    public static Map<String, Object> of(int status, String error, String message, String path) {
        return of(status, error, message, path, Map.of());
    }

    public static Map<String, Object> of(int status, String error, String message, String path, Map<String, Object> extra) {
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("timestamp", LocalDateTime.now().truncatedTo(ChronoUnit.SECONDS));
        m.put("status", status);
        m.put("error", error);
        m.put("message", message);
        m.put("path", path);
        m.putAll(extra);
        return m;
    }
}
