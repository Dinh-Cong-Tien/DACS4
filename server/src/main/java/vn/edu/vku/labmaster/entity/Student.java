package vn.edu.vku.labmaster.entity;

import jakarta.persistence.*;

import java.time.LocalDateTime;
import java.time.temporal.ChronoUnit;

/**
 * Một người trong danh sách lớp (v1.8 – bảng students), khóa (class_id, student_code). student_code lưu chữ hoa.
 * pin_hash = BCrypt của PIN 4–6 số; null = chưa kích hoạt (hoặc vừa được đặt lại PIN). Không bao giờ trả ra ngoài.
 */
@Entity
@Table(name = "students")
public class Student {
    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Integer id;

    @Column(name = "class_id", nullable = false)
    private Integer classId;

    @Column(name = "student_code", nullable = false, length = 20)
    private String studentCode;

    @Column(name = "full_name", nullable = false, length = 100)
    private String fullName;

    @Column(name = "pin_hash", length = 100)
    private String pinHash;

    @Column(name = "activated_at")
    private LocalDateTime activatedAt;

    @Column(name = "created_at", nullable = false)
    private LocalDateTime createdAt;

    protected Student() {}

    public Student(Integer classId, String studentCode, String fullName) {
        this.classId = classId;
        this.studentCode = studentCode;
        this.fullName = fullName;
    }

    @PrePersist
    void prePersist() { if (createdAt == null) createdAt = LocalDateTime.now().truncatedTo(ChronoUnit.MICROS); }

    public Integer getId() { return id; }
    public Integer getClassId() { return classId; }
    public String getStudentCode() { return studentCode; }
    public String getFullName() { return fullName; }
    public void setFullName(String fullName) { this.fullName = fullName; }
    public String getPinHash() { return pinHash; }
    public LocalDateTime getActivatedAt() { return activatedAt; }
    public boolean isActivated() { return pinHash != null; }

    /** Đặt PIN (hash) khi kích hoạt. */
    public void activate(String pinHash, LocalDateTime at) {
        this.pinHash = pinHash;
        this.activatedAt = at;
    }

    /** Giáo viên đặt lại PIN → người dùng kích hoạt lại bằng mã kích hoạt lớp. */
    public void resetPin() {
        this.pinHash = null;
        this.activatedAt = null;
    }
}
