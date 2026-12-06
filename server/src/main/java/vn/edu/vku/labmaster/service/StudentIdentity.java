package vn.edu.vku.labmaster.service;

import org.springframework.stereotype.Component;
import vn.edu.vku.labmaster.entity.Computer;
import vn.edu.vku.labmaster.entity.SessionParticipant;
import vn.edu.vku.labmaster.repository.SessionParticipantRepository;

import java.util.Optional;

/**
 * v1.11 – danh tính người gửi tin / giơ tay (docs/01 0x0037): ưu tiên người đang ở máy trong buổi đang mở
 * (session_participants ADMITTED, left_at NULL) → giá trị Agent gửi lên → tài khoản Windows của máy (làm họ tên).
 */
@Component
public class StudentIdentity {

    public record Who(String code, String name) {}

    private final SessionParticipantRepository participants;

    public StudentIdentity(SessionParticipantRepository participants) {
        this.participants = participants;
    }

    /** @param sessionId buổi đang mở của phòng máy (null = không có buổi → bỏ bước 1). */
    public Who resolve(Integer sessionId, Computer c, String payloadCode, String payloadName) {
        if (sessionId != null) {
            Optional<SessionParticipant> p = participants.findBySessionIdAndComputerIdAndLeftAtIsNull(sessionId, c.getId()).stream()
                    .filter(x -> SessionParticipant.ADMITTED.equals(x.getStatus())).findFirst();
            if (p.isPresent()) return new Who(clip(p.get().getStudentCode(), 20), clip(p.get().getFullName(), 100));
        }
        String code = clip(payloadCode, 20);
        String name = clip(payloadName, 100);
        if (code == null && name == null) return new Who(null, clip(c.getWindowsUser(), 100));
        return new Who(code, name != null ? name : clip(c.getWindowsUser(), 100));
    }

    /** strip; rỗng → null; dài hơn max → cắt. */
    static String clip(String s, int max) {
        if (s == null) return null;
        String t = s.strip();
        if (t.isEmpty()) return null;
        return t.length() > max ? t.substring(0, max) : t;
    }
}
