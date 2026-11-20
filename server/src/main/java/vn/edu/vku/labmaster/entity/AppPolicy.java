package vn.edu.vku.labmaster.entity;

import com.fasterxml.jackson.databind.JsonNode;
import jakarta.persistence.*;
import org.hibernate.annotations.JdbcTypeCode;
import org.hibernate.type.SqlTypes;

import java.time.LocalDateTime;

/** Chính sách chặn ứng dụng của phòng (v1.6 – bảng app_policies, PK = room_id). */
@Entity
@Table(name = "app_policies")
public class AppPolicy {
    @Id
    @Column(name = "room_id", nullable = false)
    private Integer roomId;

    @Enumerated(EnumType.STRING)
    @Column(nullable = false, length = 10)
    private AppPolicyMode mode = AppPolicyMode.OFF;

    /** Mảng JSON tên tiến trình đã chuẩn hóa (chữ thường, đuôi .exe). */
    @JdbcTypeCode(SqlTypes.JSON)
    @Column(columnDefinition = "jsonb", nullable = false)
    private JsonNode processes;

    @Column(length = 200)
    private String message;

    @Column(name = "updated_by")
    private Integer updatedBy;

    @Column(name = "updated_at", nullable = false)
    private LocalDateTime updatedAt;

    protected AppPolicy() {}

    public AppPolicy(Integer roomId) {
        this.roomId = roomId;
    }

    public Integer getRoomId() { return roomId; }
    public AppPolicyMode getMode() { return mode; }
    public void setMode(AppPolicyMode mode) { this.mode = mode; }
    public JsonNode getProcesses() { return processes; }
    public void setProcesses(JsonNode processes) { this.processes = processes; }
    public String getMessage() { return message; }
    public void setMessage(String message) { this.message = message; }
    public Integer getUpdatedBy() { return updatedBy; }
    public void setUpdatedBy(Integer updatedBy) { this.updatedBy = updatedBy; }
    public LocalDateTime getUpdatedAt() { return updatedAt; }
    public void setUpdatedAt(LocalDateTime updatedAt) { this.updatedAt = updatedAt; }
}
