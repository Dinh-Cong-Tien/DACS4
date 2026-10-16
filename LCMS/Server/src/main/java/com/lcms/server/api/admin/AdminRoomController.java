package com.lcms.server.api.admin;

import com.lcms.server.common.ClientIp;
import com.lcms.server.room.RoomService;
import com.lcms.server.security.AuthInterceptor;
import com.lcms.server.security.AuthUser;
import jakarta.servlet.http.HttpServletRequest;
import java.util.List;
import java.util.Map;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestAttribute;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/admin/rooms")
public class AdminRoomController {
    private final RoomService rooms;

    public AdminRoomController(RoomService rooms) { this.rooms = rooms; }

    @GetMapping
    public List<Map<String, Object>> list() { return rooms.list(); }

    @GetMapping("/{id}")
    public Map<String, Object> get(@PathVariable long id) { return rooms.get(id); }

    @PostMapping
    public Map<String, Object> create(@RequestAttribute(AuthInterceptor.ATTR) AuthUser me, @RequestBody RoomService.RoomRequest r, HttpServletRequest req) {
        return rooms.create(me, r, ClientIp.of(req));
    }

    @PutMapping("/{id}")
    public Map<String, Object> update(@RequestAttribute(AuthInterceptor.ATTR) AuthUser me, @PathVariable long id, @RequestBody RoomService.RoomRequest r, HttpServletRequest req) {
        return rooms.update(me, id, r, ClientIp.of(req));
    }

    @DeleteMapping("/{id}")
    public Map<String, Object> delete(@RequestAttribute(AuthInterceptor.ATTR) AuthUser me, @PathVariable long id, HttpServletRequest req) {
        rooms.delete(me, id, ClientIp.of(req));
        return Map.of("ok", true);
    }
}
