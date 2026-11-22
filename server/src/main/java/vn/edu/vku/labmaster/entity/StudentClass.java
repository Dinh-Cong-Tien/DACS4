package vn.edu.vku.labmaster.entity;

import jakarta.persistence.*;

import java.time.LocalDateTime;
import java.time.temporal.ChronoUnit;

/**
 * Lớp (v1.8 – bảng student_classes). activation_code: 8 ký tự [23456789ABCDEFGHJKMNPQRSTUVWXYZ] (lưu không có "-",
 * hiển thị "ABCD-EFGH"). owner_id = người tạo (giảng viên chỉ thấy lớp của mình). Không quan hệ JPA, chỉ cột id.
 */
@Entity
@Table(name = "student_classes")
public class StudentClass {
    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Integer id;

    @Column(nullable = false, length = 100)
    private String name;

    @Column(name = "activation_code", nullable = false, length = 8, unique = true)
    private String activationCode;

    @Column(name = "owner_id")
    private Integer ownerId;

    @Column(name = "created_at", nullable = false)
    private LocalDateTime createdAt;

    protected StudentClass() {}

    public StudentClass(String name, String activationCode, Integer ownerId) {
        this.name = name;
        this.activationCode = activationCode;
        this.ownerId = ownerId;
    }

    @PrePersist
    void prePersist() { if (createdAt == null) createdAt = LocalDateTime.now().truncatedTo(ChronoUnit.MICROS); }

    public Integer getId() { return id; }
    public String getName() { return name; }
    public void setName(String name) { this.name = name; }
    public String getActivationCode() { return activationCode; }
    public void setActivationCode(String activationCode) { this.activationCode = activationCode; }
    public Integer getOwnerId() { return ownerId; }
    public LocalDateTime getCreatedAt() { return createdAt; }
}
