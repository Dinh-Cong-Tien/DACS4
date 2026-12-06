package vn.edu.vku.labmaster.tcp;

import org.junit.jupiter.api.Test;

import java.io.ByteArrayInputStream;
import java.io.DataInputStream;
import java.nio.charset.StandardCharsets;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

/** v1.15 – payload VIOLATION_EVIDENCE [4B len][JSON][JPEG] (docs/01 Test Vector 8). */
class EvidenceCodecTest {

    static final byte[] JSON = "{\"examId\":1}".getBytes(StandardCharsets.UTF_8);
    static final byte[] JPEG = {(byte) 0xFF, (byte) 0xD8, (byte) 0xFF, (byte) 0xD9};
    static final String VECTOR = "00 00 00 0C 7B 22 65 78 61 6D 49 64 22 3A 31 7D FF D8 FF D9";

    static byte[] hex(String s) {
        String[] p = s.trim().split("\s+");
        byte[] b = new byte[p.length];
        for (int i = 0; i < p.length; i++) b[i] = (byte) Integer.parseInt(p[i], 16);
        return b;
    }

    @Test
    void encode_matchesTestVector8() {
        assertThat(JSON).hasSize(12);
        byte[] payload = EvidenceCodec.encode(JSON, JPEG);
        assertThat(payload).hasSize(20).isEqualTo(hex(VECTOR));
    }

    @Test
    void decode_testVector8_splitsJsonAndJpeg() {
        EvidenceCodec.Decoded d = EvidenceCodec.decode(hex(VECTOR));
        assertThat(d.json()).isEqualTo(JSON);
        assertThat(d.jpeg()).isEqualTo(JPEG);
    }

    @Test
    void fullFrame_header0x0025_length20() throws Exception {
        byte[] frame = PacketEncoder.encode(Opcode.VIOLATION_EVIDENCE, EvidenceCodec.encode(JSON, JPEG));
        assertThat(frame).startsWith(hex("4C 4D 00 25 00 00 00 14")).hasSize(28);
        Packet p = PacketDecoder.read(new DataInputStream(new ByteArrayInputStream(frame)), 8 * 1024 * 1024);
        assertThat(p.opcode()).isEqualTo(0x0025);
        assertThat(EvidenceCodec.decode(p.payload()).jpeg()).isEqualTo(JPEG);
    }

    @Test
    void decode_rejectsBadInput() {
        // quá ngắn
        assertThatThrownBy(() -> EvidenceCodec.decode(new byte[]{0, 0, 0})).isInstanceOf(IllegalArgumentException.class);
        // J = 1 (< 2)
        assertThatThrownBy(() -> EvidenceCodec.decode(hex("00 00 00 01 7B FF D8"))).isInstanceOf(IllegalArgumentException.class);
        // J > 16384
        assertThatThrownBy(() -> EvidenceCodec.decode(hex("00 00 40 01 7B 7D FF D8"))).isInstanceOf(IllegalArgumentException.class);
        // J vượt payload
        assertThatThrownBy(() -> EvidenceCodec.decode(hex("00 00 00 10 7B 7D FF D8"))).isInstanceOf(IllegalArgumentException.class);
        // ảnh không bắt đầu FF D8 (magic JPEG sai)
        assertThatThrownBy(() -> EvidenceCodec.decode(hex("00 00 00 02 7B 7D 89 50 4E 47")))
                .isInstanceOf(IllegalArgumentException.class).hasMessageContaining("FF D8");
        // thiếu ảnh
        assertThatThrownBy(() -> EvidenceCodec.decode(hex("00 00 00 02 7B 7D"))).isInstanceOf(IllegalArgumentException.class);
        // ảnh > 2 MB
        byte[] big = new byte[EvidenceCodec.MAX_JPEG + 1];
        big[0] = (byte) 0xFF;
        big[1] = (byte) 0xD8;
        assertThatThrownBy(() -> EvidenceCodec.decode(EvidenceCodec.encode("{}".getBytes(), big)))
                .isInstanceOf(IllegalArgumentException.class).hasMessageContaining("2 MB");
        // đúng 2 MB → nhận
        byte[] max = new byte[EvidenceCodec.MAX_JPEG];
        max[0] = (byte) 0xFF;
        max[1] = (byte) 0xD8;
        assertThat(EvidenceCodec.decode(EvidenceCodec.encode("{}".getBytes(), max)).jpeg()).hasSize(EvidenceCodec.MAX_JPEG);
    }
}
