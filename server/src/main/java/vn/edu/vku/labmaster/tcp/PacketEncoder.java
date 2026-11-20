package vn.edu.vku.labmaster.tcp;

import java.nio.ByteBuffer;

/** Đóng gói khung Big-Endian: [Magic 2B][Opcode 2B][Length 4B][Payload]. */
public final class PacketEncoder {

    private PacketEncoder() {}

    public static byte[] encode(int opcode, byte[] payload) {
        byte[] body = payload == null ? Packet.EMPTY : payload;
        ByteBuffer buf = ByteBuffer.allocate(PacketDecoder.HEADER_SIZE + body.length); // mặc định BIG_ENDIAN
        buf.putShort((short) PacketDecoder.MAGIC);
        buf.putShort((short) opcode);
        buf.putInt(body.length);
        buf.put(body);
        return buf.array();
    }
}
