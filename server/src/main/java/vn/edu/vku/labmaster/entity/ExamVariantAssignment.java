package vn.edu.vku.labmaster.entity;

import jakarta.persistence.*;

import java.io.Serializable;
import java.time.LocalDateTime;
import java.util.Objects;

/** v1.17 – mã đề (101..199) của 1 máy trong 1 ca thi chế độ MÃ ĐỀ (bảng 35). Đã gán thì không đổi. */
@Entity
@Table(name = "exam_variant_assignments")
@IdClass(ExamVariantAssignment.Key.class)
public class ExamVariantAssignment {

    public static class Key implements Serializable {
        private Integer examId;
        private Integer computerId;

        public Key() {}

        public Key(Integer examId, Integer computerId) {
            this.examId = examId;
            this.computerId = computerId;
        }

        @Override
        public boolean equals(Object o) {
            return o instanceof Key k && Objects.equals(examId, k.examId) && Objects.equals(computerId, k.computerId);
        }

        @Override
        public int hashCode() { return Objects.hash(examId, computerId); }
    }

    @Id
    @Column(name = "exam_id", nullable = false)
    private Integer examId;

    @Id
    @Column(name = "computer_id", nullable = false)
    private Integer computerId;

    @Column(name = "variant_code", nullable = false)
    private Short variantCode;

    @Column(name = "seat_row")
    private Short seatRow;

    @Column(name = "seat_col")
    private Short seatCol;

    @Column(name = "assigned_at", nullable = false)
    private LocalDateTime assignedAt;

    public ExamVariantAssignment() {}

    public ExamVariantAssignment(Integer examId, Integer computerId, int variantCode, Short seatRow, Short seatCol) {
        this.examId = examId;
        this.computerId = computerId;
        this.variantCode = (short) variantCode;
        this.seatRow = seatRow;
        this.seatCol = seatCol;
    }

    @PrePersist
    void prePersist() { if (assignedAt == null) assignedAt = LocalDateTime.now(); }

    public Integer getExamId() { return examId; }
    public Integer getComputerId() { return computerId; }
    public int getVariantCode() { return variantCode; }
    public Short getSeatRow() { return seatRow; }
    public Short getSeatCol() { return seatCol; }
    public LocalDateTime getAssignedAt() { return assignedAt; }
}
