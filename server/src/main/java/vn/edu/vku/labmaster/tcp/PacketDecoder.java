package vn.edu.vku.labmaster.tcp;

import java.io.DataInputStream;
import java.io.IOException;

/**
 * Đọc khung 8 byte header + N byte payload (docs/01 Mục 1, 6).
 * Luôn dùng readFully – không bao giờ giả định một lần read() trả đủ dữ liệu.
 */
public final class PacketDecoder {

    public static final int MAGIC = 0x4C4D;
    public static final int HEADER_SIZE = 8;

    private PacketDecoder() {}

    /**
     * @throws java.io.EOFException khi phía kia đóng kết nối
     * @throws ProtocolException    khi Magic sai hoặc Length ngoài [0, maxPayloadBytes]
     */
    public static Packet read(DataInputStream in, int maxPayloadBytes) throws IOException {
        int magic = in.readUnsignedShort();
        int opcode = in.readUnsignedShort();
        int length = in.readInt(); // uint32 đọc bằng int: giá trị > 2^31 thành âm → bị chặn bên dưới
        if (magic != MAGIC) {
            throw new ProtocolException(String.format("Magic sai: 0x%04X", magic));
        }
        // Kiểm giới hạn TRƯỚC khi cấp phát mảng (chống OOM do gói rác)
        if (length < 0 || length > maxPayloadBytes) {
            throw new ProtocolException("Payload length ngoài giới hạn: " + Integer.toUnsignedString(length));
        }
        if (length == 0) {
            return new Packet(opcode, Packet.EMPTY);
        }
        byte[] payload = new byte[length];
        in.readFully(payload);
        return new Packet(opcode, payload);
    }
}
