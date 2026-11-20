package vn.edu.vku.labmaster.controller;

import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.*;
import vn.edu.vku.labmaster.dto.AlertDtos.AlertDto;
import vn.edu.vku.labmaster.dto.AlertDtos.AlertRuleDto;
import vn.edu.vku.labmaster.dto.AlertDtos.AlertRuleUpdate;
import vn.edu.vku.labmaster.security.AuthUser;
import vn.edu.vku.labmaster.security.RoomAccessService;
import vn.edu.vku.labmaster.service.AlertService;

import java.util.List;

/** Cảnh báo tài nguyên + ngưỡng cảnh báo (v1.3 – docs/03 Mục 8). */
@RestController
@RequestMapping("/api/v1")
public class AlertController {

    private final AlertService alerts;
    private final RoomAccessService access;

    public AlertController(AlertService alerts, RoomAccessService access) {
        this.alerts = alerts;
        this.access = access;
    }

    @GetMapping("/alerts")
    public List<AlertDto> list(@RequestParam(required = false) String status,
                               @RequestParam(required = false) Integer computerId,
                               @RequestParam(defaultValue = "100") int limit,
                               @AuthenticationPrincipal AuthUser user) {
        if (computerId != null) access.requireComputer(user, computerId);
        return alerts.list(status, computerId, limit, access.accessibleRoomIds(user)); // v1.5: theo phòng hiện tại của máy
    }

    @PostMapping("/alerts/{id}/ack")
    public AlertDto ack(@PathVariable Long id, @AuthenticationPrincipal AuthUser user) {
        return alerts.acknowledge(id, user, computerId -> access.requireComputer(user, computerId));
    }

    @GetMapping("/alert-rules")
    public List<AlertRuleDto> rules() {
        return alerts.listRules();
    }

    @PutMapping("/alert-rules/{metric}")
    @PreAuthorize("hasRole('ADMIN')")
    public AlertRuleDto update(@PathVariable String metric, @RequestBody AlertRuleUpdate body,
                               @AuthenticationPrincipal AuthUser user) {
        return alerts.updateRule(metric, body, user);
    }
}
