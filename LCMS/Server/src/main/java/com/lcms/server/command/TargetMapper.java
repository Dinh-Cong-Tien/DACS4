package com.lcms.server.command;

import com.lcms.server.device.DeviceService;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;

public final class TargetMapper {
    private TargetMapper() {}

    public static List<CommandService.Target> of(DeviceService.Targets t) { return of(t.devices()); }

    public static List<CommandService.Target> of(List<Map<String, Object>> devices) {
        List<CommandService.Target> out = new ArrayList<>();
        for (Map<String, Object> d : devices) {
            out.add(new CommandService.Target(((Number) d.get("id")).longValue(), (String) d.get("deviceCode"), !Boolean.FALSE.equals(d.get("enabled"))));
        }
        return out;
    }
}
