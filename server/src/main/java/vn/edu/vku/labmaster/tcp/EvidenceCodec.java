package vn.edu.vku.labmaster.tcp;

import java.nio.ByteBuffer;
import java.util.Arrays;

/**
 * v1.15 – payload {@code VIOLATION_EVIDENCE 0x0025}: {@code [4 byte Big-Endian: J][J byte JSON UTF-8][ảnh JPEG]}
 * (docs/01 Mục 3 + Test Vector 8). Hàm thuần: sai định dạng → {@link IllegalArgumentException} (handler WARN + bỏ qua,
 * không đóng kết nối).
 */
public final class EvidenceCodec {

    private EvidenceCodec() {}

    public static final int MIN_JSON = 2;
    public static final int MAX_JSON = 16 * 1024;
    public static final int MAX_JPEG = 2 * 1024 * 1024;

    public record Decoded(byte[] json, byte[] jpeg) {}

    public static byte[] encode(byte[] json, byte[] jpeg) {
        ByteBuffer b = ByteBuffer.allocate(4 + json.length + jpeg.length); // mặc định Big-Endian
        b.putInt(json.length).put(json).put(jpeg);
        return b.array();
    }

    public static Decoded decode(byte[] payload) {
        if (payload == null || payload.length < 4) throw new IllegalArgumentException("payload < 4 byte");
        int j = ByteBuffer.wrap(payload, 0, 4).getInt();
        if (j < MIN_JSON || j > MAX_JSON) throw new IllegalArgumentException("độ dài JSON không hợp lệ: " + j);
        if (4L + j > payload.length) throw new IllegalArgumentException("độ dài JSON " + j + " vượt payload " + payload.length);
        int jpegLen = payload.length - 4 - j;
        if (jpegLen < 2) throw new IllegalArgumentException("thiếu ảnh JPEG");
        if (jpegLen > MAX_JPEG) throw new IllegalArgumentException("ảnh " + jpegLen + " byte > 2 MB");
        if ((payload[4 + j] & 0xFF) != 0xFF || (payload[5 + j] & 0xFF) != 0xD8) {
            throw new IllegalArgumentException("ảnh không bắt đầu bằng FF D8");
        }
        return new Decoded(Arrays.copyOfRange(payload, 4, 4 + j), Arrays.copyOfRange(payload, 4 + j, payload.length));
    }
}
