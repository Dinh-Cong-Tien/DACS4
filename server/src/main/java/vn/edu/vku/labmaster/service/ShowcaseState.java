package vn.edu.vku.labmaster.service;

import org.springframework.stereotype.Component;
import vn.edu.vku.labmaster.tcp.ClientSession;
import vn.edu.vku.labmaster.tcp.Opcode;

import java.util.Map;

/**
 * Máy nguồn của buổi chiếu màn hình sinh viên (Student Showcase – v1.6, F1). Tách riêng để
 * {@link BroadcastService}, {@link RemoteSessionManager} và {@link StateRestorer} cùng biết máy nào đang được chiếu
 * mà không phụ thuộc vòng. Chỉ {@link BroadcastService} được đổi giá trị.
 *
 * <p>Ý nghĩa với Agent (docs/01 {@code START_REMOTE}): máy nguồn nhận {@code START_REMOTE {"showcase":true}} → nhãn minh
 * bạch "Màn hình của bạn đang được chiếu cho cả lớp". Mọi gói {@code START_REMOTE} gửi tới máy nguồn trong lúc chiếu
 * (Admin mở Remote, máy kết nối lại) đều mang payload này – gói rỗng sẽ làm Agent trả nhãn về chữ thường.
 */
@Component
public class ShowcaseState {

    private volatile Integer sourceComputerId;

    public Integer source() {
        return sourceComputerId;
    }

    void set(Integer computerId) {
        this.sourceComputerId = computerId;
    }

    public boolean isSource(Integer computerId) {
        Integer s = sourceComputerId;
        return s != null && s.equals(computerId);
    }

    public static Map<String, Object> payload(boolean showcase) {
        return Map.of("showcase", showcase);
    }

    /** START_REMOTE đúng nhãn cho máy này: máy nguồn → {@code {"showcase":true}}, máy khác → 0 byte như cũ. */
    public boolean sendStartRemote(ClientSession s, Integer computerId) {
        return isSource(computerId) ? s.sendJson(Opcode.START_REMOTE, payload(true)) : s.send(Opcode.START_REMOTE);
    }
}
