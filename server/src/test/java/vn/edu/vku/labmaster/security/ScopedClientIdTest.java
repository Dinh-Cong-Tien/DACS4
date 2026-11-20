package vn.edu.vku.labmaster.security;

import org.junit.jupiter.api.Test;

import static org.assertj.core.api.Assertions.assertThat;

/**
 * v1.5: X-Client-Id do Admin App tự sinh (không tin được). Mã nội bộ luôn gắn userId nên hai tài khoản gửi trùng
 * X-Client-Id không đụng được phiên Remote / lưới màn hình / buổi phát của nhau.
 */
class ScopedClientIdTest {

    @Test
    void sameRawIdForDifferentUsers_isDifferentInternalId() {
        assertThat(StompAuthInterceptor.scopedClientId(1, "abc"))
                .isNotEqualTo(StompAuthInterceptor.scopedClientId(2, "abc"));
    }

    @Test
    void restAndStompProduceTheSameIdForTheSameUser() {
        // REST (BroadcastController.requireClientId) và STOMP CONNECT dùng chung hàm → dọn dẹp khi ngắt WebSocket khớp.
        assertThat(StompAuthInterceptor.scopedClientId(7, "  abc ")).isEqualTo("u7:abc");
    }

    @Test
    void forgedRawIdContainingPrefixCannotCollide() {
        // user 1 gửi "2:x" → "u1:2:x"; user 12 gửi "x"... không bao giờ trùng "u1:2:x" vì tiền tố userId kết thúc bằng ':' đầu tiên.
        assertThat(StompAuthInterceptor.scopedClientId(1, "2:x")).isEqualTo("u1:2:x");
        assertThat(StompAuthInterceptor.scopedClientId(12, ":x")).isEqualTo("u12::x");
        assertThat(StompAuthInterceptor.scopedClientId(1, "2:x")).isNotEqualTo(StompAuthInterceptor.scopedClientId(12, ":x"));
    }
}
