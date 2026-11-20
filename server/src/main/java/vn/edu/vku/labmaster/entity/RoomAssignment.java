package vn.edu.vku.labmaster.entity;

import jakarta.persistence.*;

import java.io.Serializable;
import java.time.LocalDateTime;
import java.util.Objects;

/** Phân công phòng cho giáo viên (v1.5 – bảng room_assignments, docs/02). PK ghép (user_id, room_id). */
@Entity
@Table(name = "room_assignments")
@IdClass(RoomAssignment.Key.class)
public class RoomAssignment {

    @Id
    @Column(name = "user_id", nullable = false)
    private Integer userId;

    @Id
    @Column(name = "room_id", nullable = false)
    private Integer roomId;

    @Column(name = "assigned_by")
    private Integer assignedBy;

    @Column(name = "assigned_at", nullable = false)
    private LocalDateTime assignedAt;

    protected RoomAssignment() {}

    public RoomAssignment(Integer userId, Integer roomId, Integer assignedBy) {
        this.userId = userId;
        this.roomId = roomId;
        this.assignedBy = assignedBy;
    }

    @PrePersist
    void prePersist() { if (assignedAt == null) assignedAt = LocalDateTime.now(); }

    public Integer getUserId() { return userId; }
    public Integer getRoomId() { return roomId; }
    public Integer getAssignedBy() { return assignedBy; }
    public LocalDateTime getAssignedAt() { return assignedAt; }

    /** Khóa ghép cho @IdClass. */
    public static class Key implements Serializable {
        private Integer userId;
        private Integer roomId;

        public Key() {}

        public Key(Integer userId, Integer roomId) {
            this.userId = userId;
            this.roomId = roomId;
        }

        @Override
        public boolean equals(Object o) {
            return o instanceof Key k && Objects.equals(userId, k.userId) && Objects.equals(roomId, k.roomId);
        }

        @Override
        public int hashCode() {
            return Objects.hash(userId, roomId);
        }
    }
}
