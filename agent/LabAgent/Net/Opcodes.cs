namespace LabAgent.Net;

/// <summary>Opcode registry — must match docs/01 §2 exactly (never invent opcodes).</summary>
public static class Opcodes
{
    public const ushort Ping = 0x0001;
    public const ushort Pong = 0x0002;
    public const ushort MetricsReport = 0x0003;
    public const ushort HandshakeReq = 0x0004;
    public const ushort HandshakeResp = 0x0005;
    public const ushort StartRemote = 0x0010;
    public const ushort StopRemote = 0x0011;
    public const ushort ScreenFrame = 0x0012;
    public const ushort InputEvent = 0x0013;
    public const ushort StartThumbnails = 0x0014;
    public const ushort StopThumbnails = 0x0015;
    public const ushort ThumbnailFrame = 0x0016;
    public const ushort StartExam = 0x0020;
    public const ushort ExamViolation = 0x0021;
    public const ushort SubmitExam = 0x0022;
    public const ushort EndExam = 0x0023;
    public const ushort ExamResult = 0x0024;
    public const ushort LockMachine = 0x0030;
    public const ushort UnlockMachine = 0x0031;
    public const ushort Reboot = 0x0032;
    public const ushort Shutdown = 0x0033;
    public const ushort ShowMessage = 0x0034;
    public const ushort CancelPower = 0x0035; // v1.7 S→A: abort a pending reboot / shutdown
    public const ushort MessageAck = 0x0036;  // v1.7 A→S: the student pressed "Đã hiểu"
    public const ushort GetProcesses = 0x0040;
    public const ushort ProcessList = 0x0041;
    public const ushort KillProcess = 0x0042;
    public const ushort KillResult = 0x0043;
    public const ushort BroadcastStart = 0x0050;
    public const ushort BroadcastStop = 0x0051;
    public const ushort AppPolicy = 0x0060;
    public const ushort AppBlocked = 0x0061;
    public const ushort SetTerms = 0x0070;   // v1.7 S→A: "Môi trường sử dụng" (display words)
    public const ushort StudentJoin = 0x0080;   // v1.8 A→S: join the open session (PIN / ACTIVATE / CODE)
    public const ushort StudentStatus = 0x0081; // v1.8 S→A: this machine's user in the open session
    public const ushort StudentLeave = 0x0082;  // v1.8 A→S: 0 byte, leave the session

    public static string Name(ushort opcode) => opcode switch
    {
        Ping => "PING",
        Pong => "PONG",
        MetricsReport => "METRICS_REPORT",
        HandshakeReq => "HANDSHAKE_REQ",
        HandshakeResp => "HANDSHAKE_RESP",
        StartRemote => "START_REMOTE",
        StopRemote => "STOP_REMOTE",
        ScreenFrame => "SCREEN_FRAME",
        InputEvent => "INPUT_EVENT",
        StartThumbnails => "START_THUMBNAILS",
        StopThumbnails => "STOP_THUMBNAILS",
        ThumbnailFrame => "THUMBNAIL_FRAME",
        StartExam => "START_EXAM",
        ExamViolation => "EXAM_VIOLATION",
        SubmitExam => "SUBMIT_EXAM",
        EndExam => "END_EXAM",
        ExamResult => "EXAM_RESULT",
        LockMachine => "LOCK_MACHINE",
        UnlockMachine => "UNLOCK_MACHINE",
        Reboot => "REBOOT",
        Shutdown => "SHUTDOWN",
        ShowMessage => "SHOW_MESSAGE",
        CancelPower => "CANCEL_POWER",
        MessageAck => "MESSAGE_ACK",
        GetProcesses => "GET_PROCESSES",
        ProcessList => "PROCESS_LIST",
        KillProcess => "KILL_PROCESS",
        KillResult => "KILL_RESULT",
        BroadcastStart => "BROADCAST_START",
        BroadcastStop => "BROADCAST_STOP",
        AppPolicy => "APP_POLICY",
        AppBlocked => "APP_BLOCKED",
        SetTerms => "SET_TERMS",
        StudentJoin => "STUDENT_JOIN",
        StudentStatus => "STUDENT_STATUS",
        StudentLeave => "STUDENT_LEAVE",
        _ => $"0x{opcode:X4}",
    };
}
