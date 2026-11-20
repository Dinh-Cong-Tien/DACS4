package vn.edu.vku.labmaster.tcp;

import org.junit.jupiter.api.Test;

import java.io.ByteArrayInputStream;
import java.io.DataInputStream;
import java.io.EOFException;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.util.HexFormat;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

/** Test Vectors 1–7 bắt buộc (docs/01 Mục 5). */
class PacketCodecTest {

    private static final int MAX = 8_388_608;
    private static final HexFormat HEX = HexFormat.ofDelimiter(" ").withUpperCase();

    private static final String V1 = "4C 4D 00 01 00 00 00 00";
    private static final String V2 = "4C 4D 00 02 00 00 00 00";
    private static final String V3 = "4C 4D 00 03 00 00 00 17 7B 22 63 70 75 22 3A 32 35 2E 35 2C 22 72 61 6D 22 3A 36 30 2E 30 7D";
    private static final String V4 = "4C 4D 00 30 00 00 00 00";
    private static final String V3_PAYLOAD = "{\"cpu\":25.5,\"ram\":60.0}";

    private static byte[] hex(String s) {
        return HEX.parseHex(s);
    }

    private static DataInputStream in(byte[] b) {
        return new DataInputStream(new ByteArrayInputStream(b));
    }

    @Test
    void vector1_ping() {
        assertThat(HEX.formatHex(PacketEncoder.encode(Opcode.PING, null))).isEqualTo(V1);
    }

    @Test
    void vector2_pong() {
        assertThat(HEX.formatHex(PacketEncoder.encode(Opcode.PONG, new byte[0]))).isEqualTo(V2);
    }

    @Test
    void vector3_metrics() throws Exception {
        byte[] encoded = PacketEncoder.encode(Opcode.METRICS_REPORT, V3_PAYLOAD.getBytes(StandardCharsets.UTF_8));
        assertThat(HEX.formatHex(encoded)).isEqualTo(V3);
        Packet p = PacketDecoder.read(in(hex(V3)), MAX);
        assertThat(p.opcode()).isEqualTo(Opcode.METRICS_REPORT);
        assertThat(p.payloadAsString()).isEqualTo(V3_PAYLOAD);
    }

    @Test
    void vector4_lock() {
        assertThat(HEX.formatHex(PacketEncoder.encode(Opcode.LOCK_MACHINE, null))).isEqualTo(V4);
    }

    @Test
    void vector5_wrongMagic_throws() {
        assertThatThrownBy(() -> PacketDecoder.read(in(hex("4C 4E 00 01 00 00 00 00")), MAX))
                .isInstanceOf(ProtocolException.class);
    }

    @Test
    void vector6_hugeLength_throwsWithoutAllocating() {
        // Chỉ có 8 byte header: nếu decoder cấp phát 2 GB rồi readFully thì sẽ OOM / EOF thay vì ProtocolException
        assertThatThrownBy(() -> PacketDecoder.read(in(hex("4C 4D 00 03 7F FF FF FF")), MAX))
                .isInstanceOf(ProtocolException.class);
        // uint32 > 2^31 (đọc bằng int thành âm) cũng bị chặn
        assertThatThrownBy(() -> PacketDecoder.read(in(hex("4C 4D 00 03 FF FF FF FF")), MAX))
                .isInstanceOf(ProtocolException.class);
    }

    @Test
    void vector7_concatenatedPackets() throws Exception {
        byte[] all = hex(V1 + " " + V3 + " " + V2);
        assertThat(all).hasSize(47);
        DataInputStream s = in(all);
        assertThat(PacketDecoder.read(s, MAX).opcode()).isEqualTo(Opcode.PING);
        Packet m = PacketDecoder.read(s, MAX);
        assertThat(m.opcode()).isEqualTo(Opcode.METRICS_REPORT);
        assertThat(m.payloadAsString()).isEqualTo(V3_PAYLOAD);
        assertThat(PacketDecoder.read(s, MAX).opcode()).isEqualTo(Opcode.PONG);
        assertThatThrownBy(() -> PacketDecoder.read(s, MAX)).isInstanceOf(EOFException.class);
    }

    @Test
    void vector7_fragmentedOneByteAtATime() throws Exception {
        byte[] v3 = hex(V3);
        InputStream trickle = new InputStream() {
            int pos = 0;

            @Override
            public int read() {
                return pos < v3.length ? (v3[pos++] & 0xFF) : -1;
            }

            @Override
            public int read(byte[] b, int off, int len) {
                if (pos >= v3.length) return -1;
                if (len == 0) return 0;
                b[off] = v3[pos++]; // tối đa 1 byte mỗi lần đọc
                return 1;
            }
        };
        Packet p = PacketDecoder.read(new DataInputStream(trickle), MAX);
        assertThat(p.opcode()).isEqualTo(Opcode.METRICS_REPORT);
        assertThat(p.payloadAsString()).isEqualTo(V3_PAYLOAD);
    }

    @Test
    void zeroByteOpcodeWithPayload_isFullyConsumed() throws Exception {
        // Opcode "0 byte" mà N > 0 vẫn phải đọc hết N byte để giữ đồng bộ luồng
        byte[] all = hex("4C 4D 00 01 00 00 00 02 AA BB " + V2);
        DataInputStream s = in(all);
        assertThat(PacketDecoder.read(s, MAX).payload()).hasSize(2);
        assertThat(PacketDecoder.read(s, MAX).opcode()).isEqualTo(Opcode.PONG);
    }
}
