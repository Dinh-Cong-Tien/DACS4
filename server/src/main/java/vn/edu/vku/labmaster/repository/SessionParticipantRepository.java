package vn.edu.vku.labmaster.repository;

import org.springframework.data.jpa.repository.JpaRepository;
import vn.edu.vku.labmaster.entity.SessionParticipant;

import java.util.List;
import java.util.Optional;

public interface SessionParticipantRepository extends JpaRepository<SessionParticipant, Integer> {

    List<SessionParticipant> findBySessionId(Integer sessionId);

    Optional<SessionParticipant> findBySessionIdAndStudentCode(Integer sessionId, String studentCode);

    /** Người đang ở máy trong buổi (bình thường tối đa 1). */
    List<SessionParticipant> findBySessionIdAndComputerIdAndLeftAtIsNull(Integer sessionId, Integer computerId);

    List<SessionParticipant> findBySessionIdAndLeftAtIsNull(Integer sessionId);
}
