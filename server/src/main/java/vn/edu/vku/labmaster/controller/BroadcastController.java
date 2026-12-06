package vn.edu.vku.labmaster.controller;

import org.springframework.http.ResponseEntity;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.*;
import vn.edu.vku.labmaster.dto.ApiException;
import vn.edu.vku.labmaster.entity.Computer;
import vn.edu.vku.labmaster.repository.ComputerRepository;
import vn.edu.vku.labmaster.security.AuthUser;
import vn.edu.vku.labmaster.security.RoomAccessService;
import vn.edu.vku.labmaster.service.BroadcastService;
import vn.edu.vku.labmaster.tcp.SessionRegistry;

import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;

/** docs/03 Mục 3 – Server chỉ báo Agent mở/đóng cửa sổ, hình đi thẳng qua UDP Multicast. */
@RestController
@RequestMapping("/api/v1/rooms/{roomId}/broadcast")
public class BroadcastController {

    private final BroadcastService broadcast;
    private final RoomAccessService access;
    private final ComputerRepository computers;
    private final SessionRegistry registry;

    public BroadcastController(BroadcastService broadcast, RoomAccessService access, ComputerRepository computers,
                               SessionRegistry registry) {
        this.broadcast = broadcast;
        this.access = access;
        this.computers = computers;
        this.registry = registry;
    }

    /**
     * v1.6: body tùy chọn – {@code computerIds}: chỉ chiếu cho các máy đã chọn (không gửi / rỗng = cả phòng);
     * {@code sourceComputerId}: chiếu màn hình của MÁY SINH VIÊN này (Student Showcase) thay cho màn hình giáo viên.
     */
    public record StartRequest(List<Integer> computerIds, Integer sourceComputerId, List<String> senderHosts, Integer senderPort) {
        public StartRequest(List<Integer> computerIds) {
            this(computerIds, null, null, null);
        }

        public StartRequest(List<Integer> computerIds, Integer sourceComputerId) {
            this(computerIds, sourceComputerId, null, null);
        }
    }

    @PostMapping("/start")
    public Map<String, Object> start(@PathVariable Integer roomId,
                                     @RequestBody(required = false) StartRequest body,
                                     @RequestHeader(value = "X-Client-Id", required = false) String clientId,
                                     @AuthenticationPrincipal AuthUser user) {
        RoomAccessService.requireTeaching(user); // v1.14 TEACHING: ADMIN chỉ đọc
        String cid = requireClientId(clientId, user);
        access.requireRoom(user, roomId);
        Set<Integer> targets = requireTargets(roomId, body);
        BroadcastService.Source source = requireSource(roomId, body);
        return broadcast.start(roomId, targets, source, cid, user, requireSenders(body));
    }

    private static final java.util.regex.Pattern IPV4 = java.util.regex.Pattern.compile(
            "^(25[0-5]|2[0-4]\\d|1\\d\\d|[1-9]?\\d)(\\.(25[0-5]|2[0-4]\\d|1\\d\\d|[1-9]?\\d)){3}$");

    /** v1.8.1 (docs/03 Mục 3.1): {@code senderHosts} tối đa 16 IPv4 hợp lệ, {@code senderPort} 1–65535; không gửi → null. */
    static BroadcastService.Senders requireSenders(StartRequest body) {
        if (body == null || body.senderHosts() == null || body.senderHosts().isEmpty()) return null;
        if (body.senderHosts().size() > 16) throw ApiException.badRequest("senderHosts tối đa 16 địa chỉ");
        int port = body.senderPort() == null ? 0 : body.senderPort();
        if (port < 1 || port > 65535) throw ApiException.badRequest("senderPort phải trong khoảng 1–65535");
        List<String> hosts = new java.util.ArrayList<>();
        for (String h : body.senderHosts()) {
            if (h == null || !IPV4.matcher(h).matches()) throw ApiException.badRequest("senderHosts có địa chỉ không hợp lệ: " + h);
            if (!hosts.contains(h)) hosts.add(h);
        }
        return new BroadcastService.Senders(List.copyOf(hosts), port);
    }

    /** Máy nguồn phải tồn tại, thuộc đúng phòng và đang có phiên TCP (không thì 400). */
    private BroadcastService.Source requireSource(Integer roomId, StartRequest body) {
        if (body == null || body.sourceComputerId() == null) return null;
        Computer c = computers.findById(body.sourceComputerId()).orElse(null);
        if (c == null || !roomId.equals(c.getRoomId())) throw ApiException.badRequest("Máy nguồn không thuộc phòng");
        if (!registry.isOnline(c.getId())) throw ApiException.badRequest("Máy nguồn đang ngoại tuyến");
        return new BroadcastService.Source(c.getId(), c.getComputerName());
    }

    /** Mọi máy được chọn phải tồn tại và đang thuộc đúng phòng {@code roomId} (không thì 400, không chiếu máy nào). */
    private Set<Integer> requireTargets(Integer roomId, StartRequest body) {
        if (body == null || body.computerIds() == null || body.computerIds().isEmpty()) return null;
        Set<Integer> ids = new LinkedHashSet<>();
        for (Integer id : body.computerIds()) {
            if (id == null) throw ApiException.badRequest("computerIds không được chứa null");
            ids.add(id);
        }
        if (ids.size() > 500) throw ApiException.badRequest("Chọn quá nhiều máy");
        List<Computer> found = computers.findAllById(ids);
        if (found.size() != ids.size()) throw ApiException.badRequest("Có máy được chọn không tồn tại");
        for (Computer c : found) {
            if (!roomId.equals(c.getRoomId())) {
                throw ApiException.badRequest("Máy " + c.getComputerName() + " không thuộc phòng đang chiếu");
            }
        }
        return ids;
    }

    @PostMapping("/stop")
    public ResponseEntity<Void> stop(@PathVariable Integer roomId,
                                     @RequestParam(defaultValue = "false") boolean force,
                                     @RequestHeader(value = "X-Client-Id", required = false) String clientId,
                                     @AuthenticationPrincipal AuthUser user) {
        broadcast.stop(requireClientId(clientId, user), force, user); // dừng buổi phát HIỆN TẠI bất kể roomId; v1.5: BroadcastService kiểm phân công phòng của buổi phát đó
        return ResponseEntity.noContent().build();
    }

    /**
     * v1.5: mã client do Admin App tự sinh nên không tin được → luôn gắn thêm id người dùng
     * ({@code u<userId>:<clientId>}). Nhờ vậy người dùng khác gửi trùng X-Client-Id cũng không dừng / chiếm được
     * phiên Remote, lưới màn hình hay buổi phát của người khác. Phiên STOMP dùng đúng quy tắc này
     * ({@link vn.edu.vku.labmaster.security.StompAuthInterceptor#scopedClientId}).
     */
    static String requireClientId(String clientId, AuthUser user) {
        if (clientId == null || clientId.isBlank() || clientId.length() > 64) {
            throw ApiException.badRequest("Thiếu header X-Client-Id");
        }
        return vn.edu.vku.labmaster.security.StompAuthInterceptor.scopedClientId(user.id(), clientId);
    }
}
