package vn.edu.vku.labmaster.controller;

import vn.edu.vku.labmaster.service.BroadcastService;

import java.util.List;

/** Cho test ở package khác gọi phần kiểm tra {@code senderHosts/senderPort} (package-private) của BroadcastController. */
public final class BroadcastControllerAccess {
    private BroadcastControllerAccess() {}

    public static BroadcastService.Senders senders(List<String> hosts, Integer port) {
        return BroadcastController.requireSenders(new BroadcastController.StartRequest(null, null, hosts, port));
    }
}
