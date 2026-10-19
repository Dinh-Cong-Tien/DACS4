package com.lcms.server.api.lan;

import com.lcms.server.lan.LanScannerService;
import com.lcms.server.lan.WakeOnLanService;
import com.lcms.server.security.AuthInterceptor;
import com.lcms.server.security.AuthUser;
import java.util.List;
import java.util.Map;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestAttribute;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api")
public class LanNetworkController {
    private final WakeOnLanService wol;
    private final LanScannerService scanner;

    public LanNetworkController(WakeOnLanService wol, LanScannerService scanner) {
        this.wol = wol;
        this.scanner = scanner;
    }

    @PostMapping("/devices/{id}/wake")
    public Map<String, Object> wakeDevice(@RequestAttribute(AuthInterceptor.ATTR) AuthUser me, @PathVariable long id) {
        boolean ok = wol.wakeDevice(id);
        return Map.of("success", ok, "message", ok ? "Đã phát gói tin Wake-on-LAN bật nguồn máy trạm" : "Không thể gửi gói tin");
    }

    @PostMapping("/rooms/{id}/wake")
    public Map<String, Object> wakeRoom(@RequestAttribute(AuthInterceptor.ATTR) AuthUser me, @PathVariable long id) {
        int count = wol.wakeRoom(id);
        return Map.of("success", true, "count", count, "message", "Đã gửi lệnh bật nguồn Wake-on-LAN cho " + count + " máy trong phòng");
    }

    @PostMapping("/lan/scan")
    public Map<String, Object> scanLan(@RequestAttribute(AuthInterceptor.ATTR) AuthUser me) {
        List<LanScannerService.ScannedHost> hosts = scanner.scanSubnet();
        long rogueCount = hosts.stream().filter(h -> "ROGUE".equals(h.type())).count();
        return Map.of("success", true, "total", hosts.size(), "rogueCount", rogueCount, "hosts", hosts);
    }

    @GetMapping("/lan/devices")
    public List<LanScannerService.ScannedHost> getLanDevices(@RequestAttribute(AuthInterceptor.ATTR) AuthUser me) {
        return scanner.scanSubnet();
    }

    @PostMapping("/lan/devices/claim")
    public Map<String, Object> claimDevice(@RequestAttribute(AuthInterceptor.ATTR) AuthUser me, @org.springframework.web.bind.annotation.RequestBody Map<String, Object> req) {
        String ip = (String) req.get("ip");
        String mac = (String) req.get("mac");
        String deviceCode = (String) req.get("deviceCode");
        Long roomId = req.get("roomId") != null ? ((Number) req.get("roomId")).longValue() : null;

        return scanner.claimDevice(ip, mac, deviceCode, roomId);
    }
}
