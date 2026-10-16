package com.lcms.server.device;

import java.util.List;

/** Phạm vi thao tác: ONE DEVICE / GROUP (ROOM) / ALL DEVICES / SELECTED. */
public record TargetSpec(String scope, Long deviceId, Long roomId, List<Long> deviceIds) { }
