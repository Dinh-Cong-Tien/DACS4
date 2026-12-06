package vn.edu.vku.labmaster.tcp.handler;

import org.springframework.stereotype.Component;
import vn.edu.vku.labmaster.service.EvidenceService;
import vn.edu.vku.labmaster.tcp.ClientSession;
import vn.edu.vku.labmaster.tcp.Opcode;
import vn.edu.vku.labmaster.tcp.Packet;
import vn.edu.vku.labmaster.tcp.PacketHandler;

import java.util.Set;

/**
 * v1.15 – VIOLATION_EVIDENCE (0x0025): ảnh bằng chứng {@code [4B len][JSON][JPEG]} (docs/01). Sai định dạng / ca thi /
 * hạn mức → EvidenceService log WARN và bỏ qua; KHÔNG đóng kết nối.
 */
@Component
public class EvidenceHandler implements PacketHandler {

    private final EvidenceService evidence;

    public EvidenceHandler(EvidenceService evidence) {
        this.evidence = evidence;
    }

    @Override
    public Set<Integer> opcodes() {
        return Set.of(Opcode.VIOLATION_EVIDENCE);
    }

    @Override
    public void handle(ClientSession session, Packet packet) {
        evidence.onEvidence(session, packet.payload());
    }
}
