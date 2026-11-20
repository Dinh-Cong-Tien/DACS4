package vn.edu.vku.labmaster.tcp;

import java.nio.charset.StandardCharsets;

/** Một gói tin đã giải mã: opcode (uint16) + payload (N byte). */
public record Packet(int opcode, byte[] payload) {

    public static final byte[] EMPTY = new byte[0];

    public String payloadAsString() {
        return new String(payload, StandardCharsets.UTF_8);
    }
}
