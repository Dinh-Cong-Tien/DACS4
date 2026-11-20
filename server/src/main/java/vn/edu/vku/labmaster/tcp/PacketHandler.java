package vn.edu.vku.labmaster.tcp;

import java.util.Set;

/** Handler cho một hoặc nhiều opcode. Không được chặn lâu luồng đọc (cấm Thread.sleep). */
public interface PacketHandler {

    Set<Integer> opcodes();

    void handle(ClientSession session, Packet packet) throws Exception;
}
