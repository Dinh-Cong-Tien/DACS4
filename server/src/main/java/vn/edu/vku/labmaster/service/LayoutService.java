package vn.edu.vku.labmaster.service;

import org.springframework.stereotype.Service;
import org.springframework.transaction.support.TransactionTemplate;
import vn.edu.vku.labmaster.dto.ApiException;
import vn.edu.vku.labmaster.dto.LayoutDtos.Layout;
import vn.edu.vku.labmaster.dto.LayoutDtos.LayoutRequest;
import vn.edu.vku.labmaster.dto.LayoutDtos.Seat;
import vn.edu.vku.labmaster.entity.Computer;
import vn.edu.vku.labmaster.entity.ComputerRoom;
import vn.edu.vku.labmaster.repository.ComputerRepository;
import vn.edu.vku.labmaster.repository.ComputerRoomRepository;
import vn.edu.vku.labmaster.websocket.ComputerStatusPublisher;

import java.util.*;

/**
 * Sơ đồ chỗ ngồi của phòng máy (v1.6 – F2). Lưu kích thước lưới trong computer_rooms.layout_rows/cols và chỗ ngồi
 * trong computers.seat_row/seat_col (0-based, unique theo phòng). PUT thay toàn bộ trong 1 transaction.
 */
@Service
public class LayoutService {

    public static final int MAX_DIM = 20;

    private final ComputerRoomRepository rooms;
    private final ComputerRepository computers;
    private final TransactionTemplate tx;
    private final ComputerStatusPublisher publisher;
    private final AuditService audit;

    public LayoutService(ComputerRoomRepository rooms, ComputerRepository computers, TransactionTemplate tx,
                         ComputerStatusPublisher publisher, AuditService audit) {
        this.rooms = rooms;
        this.computers = computers;
        this.tx = tx;
        this.publisher = publisher;
        this.audit = audit;
    }

    public Layout get(Integer roomId) {
        ComputerRoom r = requireRoom(roomId);
        return build(r, computers.findByRoomIdOrderByComputerNameAsc(roomId));
    }

    public Layout put(Integer roomId, LayoutRequest req, Integer actorId) {
        ComputerRoom room = requireRoom(roomId);
        List<Computer> inRoom = computers.findByRoomIdOrderByComputerNameAsc(roomId);
        List<Seat> seats = validate(req, inRoom.stream().map(Computer::getId).toList());
        int rows = req.rows(), cols = req.cols();
        tx.executeWithoutResult(st -> {
            computers.clearSeats(roomId);
            for (Seat s : seats) {
                if (computers.setSeat(s.computerId(), roomId, s.row().shortValue(), s.col().shortValue()) != 1) {
                    // máy vừa bị chuyển phòng giữa lúc kiểm tra và lúc ghi
                    throw ApiException.badRequest("Máy #" + s.computerId() + " không thuộc phòng");
                }
            }
            ComputerRoom r = rooms.findById(roomId).orElseThrow();
            r.setLayout(rows, cols);
            rooms.save(r);
        });
        Layout layout = get(roomId);
        audit.log(actorId, null, "UPDATE_LAYOUT", "roomId=" + roomId + ", " + rows + "x" + cols + ", seats=" + seats.size());
        publisher.send("/topic/rooms/" + roomId + "/layout", roomId, layout);
        return layout;
    }

    /**
     * Kiểm tra thuần (test được): rows/cols 1..20, mọi ô trong lưới, không trùng ô, không trùng máy, máy thuộc phòng.
     * @return danh sách chỗ ngồi hợp lệ.
     */
    static List<Seat> validate(LayoutRequest req, Collection<Integer> roomComputerIds) {
        if (req == null) throw ApiException.badRequest("Thiếu body");
        if (req.rows() == null || req.cols() == null || req.rows() < 1 || req.rows() > MAX_DIM || req.cols() < 1 || req.cols() > MAX_DIM) {
            throw ApiException.badRequest("Số hàng và số cột phải từ 1 đến " + MAX_DIM);
        }
        List<Seat> seats = req.seats() == null ? List.of() : req.seats();
        Set<Integer> allowed = new HashSet<>(roomComputerIds);
        Set<Integer> usedComputers = new HashSet<>();
        Set<Long> usedCells = new HashSet<>();
        for (Seat s : seats) {
            if (s == null || s.computerId() == null || s.row() == null || s.col() == null) {
                throw ApiException.badRequest("Mỗi chỗ ngồi cần computerId, row, col");
            }
            if (s.row() < 0 || s.row() >= req.rows() || s.col() < 0 || s.col() >= req.cols()) {
                throw ApiException.badRequest("Ô (" + s.row() + ", " + s.col() + ") nằm ngoài lưới " + req.rows() + "×" + req.cols());
            }
            if (!allowed.contains(s.computerId())) throw ApiException.badRequest("Máy #" + s.computerId() + " không thuộc phòng");
            if (!usedComputers.add(s.computerId())) throw ApiException.badRequest("Máy #" + s.computerId() + " được xếp 2 chỗ");
            if (!usedCells.add((long) s.row() * 1000 + s.col())) {
                throw ApiException.badRequest("Ô (" + s.row() + ", " + s.col() + ") có 2 máy");
            }
        }
        return seats;
    }

    private static Layout build(ComputerRoom r, List<Computer> list) {
        List<Seat> seats = new ArrayList<>();
        for (Computer c : list) {
            if (c.getSeatRow() != null && c.getSeatCol() != null) {
                seats.add(new Seat(c.getId(), c.getSeatRow().intValue(), c.getSeatCol().intValue()));
            }
        }
        seats.sort(Comparator.comparing(Seat::row).thenComparing(Seat::col));
        return new Layout(r.getId(), r.getLayoutRows(), r.getLayoutCols(), seats);
    }

    private ComputerRoom requireRoom(Integer roomId) {
        return rooms.findById(roomId).orElseThrow(() -> ApiException.notFound("Phòng máy " + roomId + " không tồn tại"));
    }
}
