package vn.edu.vku.labmaster.tcp;

import com.fasterxml.jackson.core.JacksonException;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Component;

import java.util.HashMap;
import java.util.List;
import java.util.Map;

/** Điều phối gói theo opcode. Opcode lạ / JSON lỗi → WARN và bỏ qua, không ngắt kết nối. */
@Component
public class PacketDispatcher {

    private static final Logger log = LoggerFactory.getLogger(PacketDispatcher.class);

    private final Map<Integer, PacketHandler> handlers = new HashMap<>();

    public PacketDispatcher(List<PacketHandler> all) {
        for (PacketHandler h : all) {
            for (Integer op : h.opcodes()) {
                PacketHandler prev = handlers.put(op, h);
                if (prev != null) {
                    throw new IllegalStateException("Hai handler cho opcode " + Opcode.name(op));
                }
            }
        }
    }

    public void dispatch(ClientSession session, Packet packet) {
        PacketHandler h = handlers.get(packet.opcode());
        if (h == null) {
            log.warn("Opcode không xác định {} từ {} – bỏ qua", Opcode.name(packet.opcode()), session.describe());
            return;
        }
        try {
            h.handle(session, packet);
        } catch (JacksonException e) {
            log.warn("Payload JSON sai ({}) từ {}: {}", Opcode.name(packet.opcode()), session.describe(), e.getOriginalMessage());
        } catch (Exception e) {
            // Không để exception của handler làm chết luồng đọc
            log.warn("Lỗi xử lý {} từ {}: {}", Opcode.name(packet.opcode()), session.describe(), e.toString());
            log.debug("Chi tiết", e);
        }
    }
}
