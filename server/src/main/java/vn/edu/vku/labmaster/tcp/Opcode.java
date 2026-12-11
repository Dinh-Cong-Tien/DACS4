package vn.edu.vku.labmaster.tcp;

/** Bảng opcode – PHẢI trùng khớp docs/01 Mục 2 (Opcode Registry Law). */
public final class Opcode {
    private Opcode() {}

    public static final int PING = 0x0001;
    public static final int PONG = 0x0002;
    public static final int METRICS_REPORT = 0x0003;
    public static final int HANDSHAKE_REQ = 0x0004;
    public static final int HANDSHAKE_RESP = 0x0005;

    public static final int START_REMOTE = 0x0010;
    public static final int STOP_REMOTE = 0x0011;
    public static final int SCREEN_FRAME = 0x0012;
    public static final int INPUT_EVENT = 0x0013;
    public static final int START_THUMBNAILS = 0x0014;
    public static final int STOP_THUMBNAILS = 0x0015;
    public static final int THUMBNAIL_FRAME = 0x0016;
    public static final int REMOTE_INFO = 0x0017;     // v1.12 – danh sách màn hình + màn hình đang stream (A→S)
    public static final int REMOTE_MONITOR = 0x0018;  // v1.12 – chọn màn hình để stream (S→A)
    public static final int CLIPBOARD_SET = 0x0019;   // v1.12 – đặt văn bản vào clipboard máy trạm (S→A)
    public static final int CLIPBOARD_GET = 0x001A;   // v1.12 – xin văn bản trong clipboard máy trạm (S→A)
    public static final int CLIPBOARD_DATA = 0x001B;  // v1.12 – trả lời CLIPBOARD_GET (A→S)
    public static final int REMOTE_QUALITY = 0x001C;  // v1.18 – chế độ + mức chất lượng Điều khiển từ xa (S→A)

    public static final int START_EXAM = 0x0020;
    public static final int EXAM_VIOLATION = 0x0021;
    public static final int SUBMIT_EXAM = 0x0022;
    public static final int END_EXAM = 0x0023;
    public static final int EXAM_RESULT = 0x0024;
    public static final int VIOLATION_EVIDENCE = 0x0025; // v1.15 – ảnh bằng chứng [4B len][JSON][JPEG] (A→S)
    public static final int CAPTURE_EVIDENCE = 0x0026;   // v1.15 – giảng viên yêu cầu chụp màn hình ngay (S→A)

    public static final int LOCK_MACHINE = 0x0030;
    public static final int UNLOCK_MACHINE = 0x0031;
    public static final int REBOOT = 0x0032;
    public static final int SHUTDOWN = 0x0033;
    public static final int SHOW_MESSAGE = 0x0034;
    public static final int CANCEL_POWER = 0x0035;  // v1.7 – hủy REBOOT / SHUTDOWN đang đếm ngược (S→A)
    public static final int MESSAGE_ACK = 0x0036;   // v1.7 – sinh viên xác nhận đã xem tin nhắn (A→S)
    public static final int STUDENT_MESSAGE = 0x0037; // v1.11 – người dùng trên máy nhắn giảng viên (A→S)
    public static final int HAND_RAISE = 0x0038;      // v1.11 – giơ tay / hạ tay (A→S)
    public static final int HAND_STATE = 0x0039;      // v1.11 – trạng thái giơ tay + thứ tự hàng chờ (S→A)
    public static final int LAUNCH = 0x003A;          // v1.19 – mở chương trình / trang web trên máy trạm (S→A)
    public static final int LAUNCH_RESULT = 0x003B;   // v1.19 – kết quả LAUNCH (A→S)
    public static final int FILE_PUSH = 0x003C;       // v1.19 – gửi 1 file tới máy trạm, Agent tải qua HTTP (S→A)
    public static final int FILE_STATUS = 0x003D;     // v1.19 – Agent báo đã lưu / lỗi nhận file (A→S)
    public static final int LOGOFF = 0x003E;          // v1.19 – đăng xuất phiên Windows có đếm ngược (S→A)

    public static final int GET_PROCESSES = 0x0040;
    public static final int PROCESS_LIST = 0x0041;
    public static final int KILL_PROCESS = 0x0042;
    public static final int KILL_RESULT = 0x0043;

    public static final int BROADCAST_START = 0x0050;
    public static final int BROADCAST_STOP = 0x0051;

    public static final int APP_POLICY = 0x0060;   // v1.6 – chế độ tập trung (S→A)
    public static final int APP_BLOCKED = 0x0061;  // v1.6 – Agent báo đã chặn ứng dụng (A→S)

    public static final int SET_TERMS = 0x0070;    // v1.7 – bộ từ hiển thị "Môi trường sử dụng" (S→A)

    public static final int STUDENT_JOIN = 0x0080;   // v1.8 – người dùng xin vào buổi (A→S)
    public static final int STUDENT_STATUS = 0x0081; // v1.8 – trạng thái người dùng của máy trong buổi (S→A)
    public static final int STUDENT_LEAVE = 0x0082;  // v1.8 – người dùng rời buổi / đăng xuất (A→S)

    public static final int WORKSPACE_START = 0x0090;   // v1.10 – phát bài tập thực hành / gia hạn (S→A)
    public static final int WORKSPACE_COLLECT = 0x0091; // v1.10 – thu bài (S→A)
    public static final int WORKSPACE_STATUS = 0x0092;  // v1.10 – Agent báo đã nhận đề / lỗi / đã nộp (A→S)
    public static final int WORKSPACE_END = 0x0093;     // v1.10 – kết thúc bài tập (S→A)

    public static final int USB_EVENT = 0x00A0;         // v1.12 – cắm / rút thiết bị USB (A→S)

    public static String name(int opcode) {
        return switch (opcode) {
            case PING -> "PING";
            case PONG -> "PONG";
            case METRICS_REPORT -> "METRICS_REPORT";
            case HANDSHAKE_REQ -> "HANDSHAKE_REQ";
            case HANDSHAKE_RESP -> "HANDSHAKE_RESP";
            case START_REMOTE -> "START_REMOTE";
            case STOP_REMOTE -> "STOP_REMOTE";
            case SCREEN_FRAME -> "SCREEN_FRAME";
            case INPUT_EVENT -> "INPUT_EVENT";
            case START_THUMBNAILS -> "START_THUMBNAILS";
            case STOP_THUMBNAILS -> "STOP_THUMBNAILS";
            case THUMBNAIL_FRAME -> "THUMBNAIL_FRAME";
            case REMOTE_INFO -> "REMOTE_INFO";
            case REMOTE_MONITOR -> "REMOTE_MONITOR";
            case CLIPBOARD_SET -> "CLIPBOARD_SET";
            case CLIPBOARD_GET -> "CLIPBOARD_GET";
            case CLIPBOARD_DATA -> "CLIPBOARD_DATA";
            case REMOTE_QUALITY -> "REMOTE_QUALITY";
            case START_EXAM -> "START_EXAM";
            case EXAM_VIOLATION -> "EXAM_VIOLATION";
            case SUBMIT_EXAM -> "SUBMIT_EXAM";
            case END_EXAM -> "END_EXAM";
            case EXAM_RESULT -> "EXAM_RESULT";
            case VIOLATION_EVIDENCE -> "VIOLATION_EVIDENCE";
            case CAPTURE_EVIDENCE -> "CAPTURE_EVIDENCE";
            case LOCK_MACHINE -> "LOCK_MACHINE";
            case UNLOCK_MACHINE -> "UNLOCK_MACHINE";
            case REBOOT -> "REBOOT";
            case SHUTDOWN -> "SHUTDOWN";
            case SHOW_MESSAGE -> "SHOW_MESSAGE";
            case CANCEL_POWER -> "CANCEL_POWER";
            case MESSAGE_ACK -> "MESSAGE_ACK";
            case STUDENT_MESSAGE -> "STUDENT_MESSAGE";
            case HAND_RAISE -> "HAND_RAISE";
            case HAND_STATE -> "HAND_STATE";
            case LAUNCH -> "LAUNCH";
            case LAUNCH_RESULT -> "LAUNCH_RESULT";
            case FILE_PUSH -> "FILE_PUSH";
            case FILE_STATUS -> "FILE_STATUS";
            case LOGOFF -> "LOGOFF";
            case GET_PROCESSES -> "GET_PROCESSES";
            case PROCESS_LIST -> "PROCESS_LIST";
            case KILL_PROCESS -> "KILL_PROCESS";
            case KILL_RESULT -> "KILL_RESULT";
            case BROADCAST_START -> "BROADCAST_START";
            case BROADCAST_STOP -> "BROADCAST_STOP";
            case APP_POLICY -> "APP_POLICY";
            case APP_BLOCKED -> "APP_BLOCKED";
            case SET_TERMS -> "SET_TERMS";
            case STUDENT_JOIN -> "STUDENT_JOIN";
            case STUDENT_STATUS -> "STUDENT_STATUS";
            case STUDENT_LEAVE -> "STUDENT_LEAVE";
            case WORKSPACE_START -> "WORKSPACE_START";
            case WORKSPACE_COLLECT -> "WORKSPACE_COLLECT";
            case WORKSPACE_STATUS -> "WORKSPACE_STATUS";
            case WORKSPACE_END -> "WORKSPACE_END";
            case USB_EVENT -> "USB_EVENT";
            default -> String.format("0x%04X", opcode);
        };
    }
}
