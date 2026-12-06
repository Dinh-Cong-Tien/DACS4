package vn.edu.vku.labmaster.entity;

/** v1.12 – loại sự kiện dòng thời gian (activity_events.type, CHECK trong db/init.sql bảng 26). */
public enum ActivityType {
    ONLINE, OFFLINE, IDLE_START, IDLE_END, USB_IN, USB_OUT, LOCK, UNLOCK, REMOTE_START, REMOTE_STOP,
    EXAM_START, EXAM_SUBMIT, VIOLATION, APP_BLOCKED, HAND_RAISE, MESSAGE
}
