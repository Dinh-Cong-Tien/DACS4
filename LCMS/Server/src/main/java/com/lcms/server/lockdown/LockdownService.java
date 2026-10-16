package com.lcms.server.lockdown;

import com.lcms.server.command.CommandService;
import com.lcms.server.command.TargetMapper;
import com.lcms.server.common.Check;
import com.lcms.server.common.Events;
import com.lcms.server.device.DeviceService;
import com.lcms.server.device.TargetSpec;
import com.lcms.server.security.AuthUser;
import java.util.LinkedHashMap;
import java.util.Map;
import org.springframework.context.event.EventListener;
import org.springframework.stereotype.Service;

/**
 * Lock / Unlock (một máy, nhóm, tất cả). Chỉ ADMIN; chỉ trên Managed Device đã có Agent được cấp credential.
 * Agent áp dụng chế độ khóa kiểu kiosk của chính nó (không vô hiệu hóa bảo mật hệ điều hành) và có fail-safe tự mở khóa.
 */
@Service
public class LockdownService {
    private final DeviceService devices;
    private final CommandService commands;

    public LockdownService(DeviceService devices, CommandService commands) {
        this.devices = devices;
        this.commands = commands;
    }

    public Map<String, Object> lock(AuthUser admin, TargetSpec spec, String message, String ip) {
        Map<String, Object> payload = new LinkedHashMap<>();
        String m = Check.optionalText(message, 200);
        if (m != null) payload.put("message", m);
        return run(admin, spec, "LOCK", payload, ip);
    }

    public Map<String, Object> unlock(AuthUser admin, TargetSpec spec, String ip) {
        return run(admin, spec, "UNLOCK", Map.of(), ip);
    }

    private Map<String, Object> run(AuthUser admin, TargetSpec spec, String type, Map<String, Object> payload, String ip) {
        DeviceService.Targets t = devices.resolveTargets(spec);
        String groupType = "ALL".equals(t.label()) ? type + "_ALL" : type;
        return commands.dispatch(admin, groupType, t.label(), TargetMapper.of(t), type, payload, ip);
    }

    /** Khi Agent xác nhận thành công → cập nhật trạng thái locked của thiết bị. */
    @EventListener
    public void onCommandCompleted(Events.CommandCompleted e) {
        if (!"SUCCESS".equals(e.status())) return;
        if ("LOCK".equals(e.type())) devices.setLocked(e.deviceId(), true);
        else if ("UNLOCK".equals(e.type())) devices.setLocked(e.deviceId(), false);
    }
}
