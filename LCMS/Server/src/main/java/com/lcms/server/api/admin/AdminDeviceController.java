package com.lcms.server.api.admin;

import com.lcms.server.common.ClientIp;
import com.lcms.server.device.DeviceService;
import com.lcms.server.security.AuthInterceptor;
import com.lcms.server.security.AuthUser;
import com.lcms.server.session.SessionService;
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
@RequestMapping("/api/admin/devices")
public class AdminDeviceController {
    private final DeviceService devices;
    private final SessionService sessions;

    public AdminDeviceController(DeviceService devices, SessionService sessions) {
        this.devices = devices;
        this.sessions = sessions;
    }

    public record RoomAssign(Long roomId) { }

    public record EnableRequest(boolean enabled) { }

    @PostMapping
    public Map<String, Object> create(@RequestAttribute(AuthInterceptor.ATTR) AuthUser me, @RequestBody DeviceService.DeviceRequest r, HttpServletRequest req) {
        return devices.create(me, r, ClientIp.of(req));
    }

    @PutMapping("/{id}")
    public Map<String, Object> update(@RequestAttribute(AuthInterceptor.ATTR) AuthUser me, @PathVariable long id, @RequestBody DeviceService.DeviceRequest r, HttpServletRequest req) {
        return devices.update(me, id, r, ClientIp.of(req));
    }

    @PutMapping("/{id}/room")
    public Map<String, Object> room(@RequestAttribute(AuthInterceptor.ATTR) AuthUser me, @PathVariable long id, @RequestBody RoomAssign r, HttpServletRequest req) {
        return devices.assignRoom(me, id, r.roomId(), ClientIp.of(req));
    }

    @PutMapping("/{id}/enabled")
    public Map<String, Object> enabled(@RequestAttribute(AuthInterceptor.ATTR) AuthUser me, @PathVariable long id, @RequestBody EnableRequest r, HttpServletRequest req) {
        return devices.setEnabled(me, id, r.enabled(), ClientIp.of(req));
    }

    @DeleteMapping("/{id}")
    public Map<String, Object> delete(@RequestAttribute(AuthInterceptor.ATTR) AuthUser me, @PathVariable long id, HttpServletRequest req) {
        devices.delete(me, id, ClientIp.of(req));
        return Map.of("ok", true);
    }

    @GetMapping("/{id}/view-history")
    public List<Map<String, Object>> viewHistory(@PathVariable long id) { return sessions.deviceViewHistory(id, 20); }
}
