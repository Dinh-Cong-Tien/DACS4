package vn.edu.vku.labmaster.dto;

import org.springframework.http.HttpStatus;

import java.util.Map;

/** Lỗi nghiệp vụ → GlobalExceptionHandler trả theo định dạng docs/03 Mục 0. */
public class ApiException extends RuntimeException {

    private final HttpStatus status;
    private final String error;
    private final Map<String, Object> extra;

    public ApiException(HttpStatus status, String error, String message) {
        this(status, error, message, Map.of());
    }

    public ApiException(HttpStatus status, String error, String message, Map<String, Object> extra) {
        super(message);
        this.status = status;
        this.error = error;
        this.extra = extra;
    }

    public HttpStatus status() { return status; }
    public String error() { return error; }
    public Map<String, Object> extra() { return extra; }

    public static ApiException badRequest(String message) {
        return new ApiException(HttpStatus.BAD_REQUEST, "VALIDATION_ERROR", message);
    }

    public static ApiException notFound(String message) {
        return new ApiException(HttpStatus.NOT_FOUND, "NOT_FOUND", message);
    }

    public static ApiException conflict(String error, String message) {
        return new ApiException(HttpStatus.CONFLICT, error, message);
    }

    public static ApiException forbidden(String message) {
        return new ApiException(HttpStatus.FORBIDDEN, "FORBIDDEN", message);
    }

    public static ApiException unauthorized(String message) {
        return new ApiException(HttpStatus.UNAUTHORIZED, "UNAUTHORIZED", message);
    }
}
