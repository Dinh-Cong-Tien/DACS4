package vn.edu.vku.labmaster.service;

import org.junit.jupiter.api.Test;
import vn.edu.vku.labmaster.dto.ApiException;
import vn.edu.vku.labmaster.dto.LayoutDtos.LayoutRequest;
import vn.edu.vku.labmaster.dto.LayoutDtos.Seat;

import java.util.Arrays;
import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

/** v1.6 F2 – PUT /rooms/{id}/layout: rows/cols 1..20, ô trong lưới, không trùng ô / máy, máy thuộc phòng. */
class LayoutValidationTest {

    static final List<Integer> ROOM = List.of(1, 2, 3);

    private static void bad(LayoutRequest r, String msg) {
        assertThatThrownBy(() -> LayoutService.validate(r, ROOM)).isInstanceOf(ApiException.class).hasMessageContaining(msg);
    }

    @Test
    void valid_andEmptySeatsAllowed() {
        assertThat(LayoutService.validate(new LayoutRequest(5, 8, List.of(new Seat(1, 0, 0), new Seat(2, 4, 7))), ROOM)).hasSize(2);
        assertThat(LayoutService.validate(new LayoutRequest(1, 1, null), ROOM)).isEmpty();
        assertThat(LayoutService.validate(new LayoutRequest(20, 20, List.of(new Seat(3, 19, 19))), ROOM)).hasSize(1);
    }

    @Test
    void dimensions() {
        bad(new LayoutRequest(0, 8, List.of()), "1 đến 20");
        bad(new LayoutRequest(5, 21, List.of()), "1 đến 20");
        bad(new LayoutRequest(null, 8, List.of()), "1 đến 20");
        bad(null, "Thiếu body");
    }

    @Test
    void cellOutsideGrid() {
        bad(new LayoutRequest(5, 8, List.of(new Seat(1, 5, 0))), "ngoài lưới");
        bad(new LayoutRequest(5, 8, List.of(new Seat(1, 0, 8))), "ngoài lưới");
        bad(new LayoutRequest(5, 8, List.of(new Seat(1, -1, 0))), "ngoài lưới");
    }

    @Test
    void duplicates_andForeignComputer() {
        bad(new LayoutRequest(5, 8, List.of(new Seat(1, 0, 0), new Seat(2, 0, 0))), "có 2 máy");
        bad(new LayoutRequest(5, 8, List.of(new Seat(1, 0, 0), new Seat(1, 0, 1))), "2 chỗ");
        bad(new LayoutRequest(5, 8, List.of(new Seat(99, 0, 0))), "không thuộc phòng");
        bad(new LayoutRequest(5, 8, Arrays.asList(new Seat(1, null, 0))), "computerId, row, col");
    }

    @Test
    void seatLabel() {
        assertThat(ClassSessionService.rowLabel(0)).isEqualTo("A");
        assertThat(ClassSessionService.rowLabel(1)).isEqualTo("B");
        assertThat(ClassSessionService.rowLabel(19)).isEqualTo("T");
    }
}
