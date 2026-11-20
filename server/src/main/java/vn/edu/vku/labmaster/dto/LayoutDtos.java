package vn.edu.vku.labmaster.dto;

import java.util.List;

/** Sơ đồ phòng máy (v1.6 – F2, docs/03 Mục 9). row/col 0-based. */
public final class LayoutDtos {

    private LayoutDtos() {}

    public record Seat(Integer computerId, Integer row, Integer col) {}

    /** GET /rooms/{id}/layout và payload /topic/rooms/{id}/layout. seats sắp theo (row, col). */
    public record Layout(Integer roomId, int rows, int cols, List<Seat> seats) {}

    /** PUT /rooms/{id}/layout – thay TOÀN BỘ (máy không có trong seats = chưa xếp chỗ). roomId trong body (nếu có) bị bỏ qua. */
    public record LayoutRequest(Integer rows, Integer cols, List<Seat> seats) {}
}
