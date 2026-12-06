package vn.edu.vku.labmaster.entity;

import com.fasterxml.jackson.databind.JsonNode;
import jakarta.persistence.*;
import org.hibernate.annotations.JdbcTypeCode;
import org.hibernate.type.SqlTypes;

import java.io.Serializable;
import java.time.LocalDateTime;
import java.util.Objects;

/**
 * Ngoại lệ kiểm soát ứng dụng theo máy (v1.13 – bảng app_policy_exceptions, docs/02 bảng 29). PK ghép (room_id,
 * computer_id). extra_processes rỗng = máy được miễn hoàn toàn; có mục = được dùng thêm các ứng dụng đó.
 */
@Entity
@Table(name = "app_policy_exceptions")
@IdClass(AppPolicyException.Key.class)
public class AppPolicyException {

    @Id
    @Column(name = "room_id", nullable = false)
    private Integer roomId;

    @Id
    @Column(name = "computer_id", nullable = false)
    private Integer computerId;

    /** Mảng JSON tên tiến trình đã chuẩn hóa (như app_policies.processes, ≤ 50 mục). */
    @JdbcTypeCode(SqlTypes.JSON)
    @Column(name = "extra_processes", columnDefinition = "jsonb", nullable = false)
    private JsonNode extraProcesses;

    @Column(length = 100)
    private String note;

    @Column(name = "updated_by")
    private Integer updatedBy;

    @Column(name = "updated_at", nullable = false)
    private LocalDateTime updatedAt;

    protected AppPolicyException() {}

    public AppPolicyException(Integer roomId, Integer computerId) {
        this.roomId = roomId;
        this.computerId = computerId;
    }

    @PrePersist
    void prePersist() { if (updatedAt == null) updatedAt = LocalDateTime.now(); }

    public Integer getRoomId() { return roomId; }
    public Integer getComputerId() { return computerId; }
    public JsonNode getExtraProcesses() { return extraProcesses; }
    public void setExtraProcesses(JsonNode extraProcesses) { this.extraProcesses = extraProcesses; }
    public String getNote() { return note; }
    public void setNote(String note) { this.note = note; }
    public Integer getUpdatedBy() { return updatedBy; }
    public void setUpdatedBy(Integer updatedBy) { this.updatedBy = updatedBy; }
    public LocalDateTime getUpdatedAt() { return updatedAt; }
    public void setUpdatedAt(LocalDateTime updatedAt) { this.updatedAt = updatedAt; }

    /** Khóa ghép cho @IdClass. */
    public static class Key implements Serializable {
        private Integer roomId;
        private Integer computerId;

        public Key() {}

        public Key(Integer roomId, Integer computerId) {
            this.roomId = roomId;
            this.computerId = computerId;
        }

        @Override
        public boolean equals(Object o) {
            return o instanceof Key k && Objects.equals(roomId, k.roomId) && Objects.equals(computerId, k.computerId);
        }

        @Override
        public int hashCode() {
            return Objects.hash(roomId, computerId);
        }
    }
}
