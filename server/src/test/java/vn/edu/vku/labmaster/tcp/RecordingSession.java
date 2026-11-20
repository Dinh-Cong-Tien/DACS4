package vn.edu.vku.labmaster.tcp;

import com.fasterxml.jackson.databind.JsonNode;

import java.io.IOException;
import java.util.ArrayList;
import java.util.List;

/** ClientSession giả cho unit test: ghi lại mọi gói đã gửi thay vì ghi socket. */
public class RecordingSession extends ClientSession {

    public record Sent(int opcode, byte[] payload) {
        public JsonNode json() {
            try {
                return Json.parse(payload);
            } catch (IOException e) {
                throw new IllegalStateException(e);
            }
        }
    }

    public final List<Sent> sent = new ArrayList<>();

    public RecordingSession(Integer computerId, String mac, Integer roomId, String name) {
        super("10.0.0." + computerId);
        bind(computerId, mac, roomId, name);
    }

    @Override
    public synchronized boolean send(int opcode, byte[] payload) {
        if (isClosed()) return false;
        sent.add(new Sent(opcode, payload == null ? Packet.EMPTY : payload));
        return true;
    }

    public Sent last(int opcode) {
        for (int i = sent.size() - 1; i >= 0; i--) {
            if (sent.get(i).opcode() == opcode) return sent.get(i);
        }
        return null;
    }
}
