package vn.edu.vku.labmaster.entity;

/** Hành động của lịch hẹn giờ (v1.6) – trùng CHECK của schedules.action. */
public enum ScheduleAction {
    WAKE_ON_LAN, SHUTDOWN, LOCK_SCREEN, UNLOCK_SCREEN, START_EXAM, END_EXAM, START_SESSION, END_SESSION, FOCUS_ON, FOCUS_OFF;

    /**
     * v1.14 (ADR-018) – hành động GIẢNG DẠY: ADMIN không được tạo / sửa / bật-tắt / chạy ngay (403 FORBIDDEN); lúc chạy,
     * người tạo là ADMIN → không chạy. Còn lại (bật / tắt / khóa / mở máy) là vận hành hạ tầng.
     */
    public boolean isTeaching() {
        return switch (this) {
            case START_EXAM, END_EXAM, START_SESSION, END_SESSION, FOCUS_ON, FOCUS_OFF -> true;
            default -> false;
        };
    }
}
