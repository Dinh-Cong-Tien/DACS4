using System.Text.Encodings.Web;
using System.Text.Json;
using System.Text.Json.Serialization;
using System.Text.Unicode;

namespace LabAgent.Net;

/// <summary><c>HANDSHAKE_REQ.specs</c> (docs/01 §3, task 2.2).</summary>
public sealed record HardwareSpecsDto(
    [property: JsonPropertyName("os")] string Os,
    [property: JsonPropertyName("cpu")] string Cpu,
    [property: JsonPropertyName("ramGb")] double RamGb,
    [property: JsonPropertyName("diskGb")] double DiskGb);

/// <summary>
/// v1.7 <c>HANDSHAKE_REQ.failSafe</c> (docs/01 §3, docs/07 §1c): the watchdog unlocked this machine while the Server was
/// unreachable. <c>at</c> = local ISO-8601 time of the (latest) activation, <c>silenceSeconds</c> = seconds without a
/// server packet at that moment, <c>states</c> ⊆ {EXAM, LOCKED, BROADCAST}, <c>count</c> = activations since the
/// last accepted handshake.
/// </summary>
public sealed record FailSafeReportDto(
    [property: JsonPropertyName("at")] string At,
    [property: JsonPropertyName("silenceSeconds")] double SilenceSeconds,
    [property: JsonPropertyName("states")] string[] States,
    [property: JsonPropertyName("count")] int Count);

/// <summary><c>0x0004 HANDSHAKE_REQ</c>. <c>windowsUser</c> (v1.6, attendance): see <see cref="CleanWindowsUser"/>.</summary>
public sealed record HandshakeRequest(
    [property: JsonPropertyName("macAddress")] string MacAddress,
    [property: JsonPropertyName("computerName")] string ComputerName,
    [property: JsonPropertyName("secretToken")] string SecretToken,
    [property: JsonPropertyName("roomId")] int? RoomId,
    [property: JsonPropertyName("agentVersion")] string AgentVersion,
    [property: JsonPropertyName("specs")] HardwareSpecsDto? Specs,
    [property: JsonPropertyName("windowsUser")] string? WindowsUser = null,
    [property: JsonPropertyName("failSafe")] FailSafeReportDto? FailSafe = null)
{
    public const int MaxWindowsUserLength = 100;

    /// <summary>
    /// <c>Environment.UserName</c> (no domain) trimmed and cut to 100 chars (never splitting a surrogate pair);
    /// blank → null (docs/01 §3: the field is optional).
    /// </summary>
    public static string? CleanWindowsUser(string? userName)
    {
        if (string.IsNullOrWhiteSpace(userName))
        {
            return null;
        }

        string user = userName.Trim();
        int slash = user.LastIndexOf('\\');
        if (slash >= 0)
        {
            user = user[(slash + 1)..].Trim(); // defensive: "DOMAIN\user" → "user"
        }

        if (user.Length > MaxWindowsUserLength)
        {
            int cut = MaxWindowsUserLength;
            if (char.IsHighSurrogate(user[cut - 1]))
            {
                cut--;
            }

            user = user[..cut];
        }

        return user.Length == 0 ? null : user;
    }
}

/// <summary><c>0x0005 HANDSHAKE_RESP</c>.</summary>
public sealed record HandshakeResponse(
    [property: JsonPropertyName("accepted")] bool Accepted,
    [property: JsonPropertyName("computerId")] long? ComputerId,
    [property: JsonPropertyName("heartbeatIntervalMs")] int? HeartbeatIntervalMs,
    [property: JsonPropertyName("reason")] string? Reason,
    [property: JsonPropertyName("terms")] Core.AgentTerms? Terms = null);

/// <summary><c>0x0003 METRICS_REPORT</c>: % used, 1 decimal.</summary>
public sealed record MetricsReport(
    [property: JsonPropertyName("cpu")] double Cpu,
    [property: JsonPropertyName("ram")] double Ram,
    [property: JsonPropertyName("disk")] double Disk,
    [property: JsonPropertyName("broadcast"), JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)] Broadcast.BroadcastRxDto? Broadcast = null,
    [property: JsonPropertyName("activeApp"), JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)] ActiveAppField? ActiveApp = null,
    [property: JsonPropertyName("idleSeconds"), JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)] long? IdleSeconds = null,
    [property: JsonPropertyName("openApps"), JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)] IReadOnlyList<ActiveAppDto>? OpenApps = null);

/// <summary>
/// <c>0x0021 EXAM_VIOLATION</c>. v1.15: <c>eventId</c> ("e-" + 8 hex, links the <c>VIOLATION_EVIDENCE</c> screenshot) and
/// <c>severity</c> (<c>WARN</c> | <c>INFO</c> – INFO is recorded but never counts toward the risk score, e.g. the
/// start-of-exam tool sweep). Both optional on the wire (null when absent).
/// </summary>
public sealed record ExamViolation(
    [property: JsonPropertyName("examId")] int ExamId,
    [property: JsonPropertyName("violationType")] string ViolationType,
    [property: JsonPropertyName("details")] string? Details,
    [property: JsonPropertyName("eventId")] string? EventId = null,
    [property: JsonPropertyName("severity")] string? Severity = null)
{
    public const string VmDetected = "VM_DETECTED";
    public const string MultiMonitor = "MULTI_MONITOR";
    public const string FocusLost = "FOCUS_LOST";

    /// <summary>v1.8.9: Agent đã tắt (hoặc không tắt được) một tiến trình / công cụ trong giờ thi.</summary>
    public const string ToolBlocked = "TOOL_BLOCKED";

    /// <summary>v1.12: cắm ổ nhớ / điện thoại / USB mạng trong giờ thi (docs/01 0x00A0).</summary>
    public const string UsbDevice = "USB_DEVICE";
}

/// <summary><c>0x0030 LOCK_MACHINE</c> (payload optional).</summary>
/// <summary><c>0x0030 LOCK_MACHINE</c>; v1.7: <c>from</c> (teacher) and <c>autoUnlockSeconds</c> (time-limited lock).</summary>
public sealed record LockMachinePayload(
    [property: JsonPropertyName("message")] string? Message,
    [property: JsonPropertyName("from")] string? From = null,
    [property: JsonPropertyName("autoUnlockSeconds")] int? AutoUnlockSeconds = null);

/// <summary><c>0x0040 GET_PROCESSES</c>.</summary>
public sealed record GetProcessesRequest([property: JsonPropertyName("requestId")] string? RequestId);

/// <summary>
/// One <c>PROCESS_LIST</c> row. v1.7: <c>cpuPercent</c> (share of the whole machine over a 0.5 s sample, null when it
/// could not be measured), <c>windowTitle</c> (main window, ≤ 120 chars, null for background processes) and
/// <c>isProtected</c> (the agent refuses to kill it – same list as focus mode).
/// </summary>
public sealed record ProcessInfoDto(
    [property: JsonPropertyName("pid")] int Pid,
    [property: JsonPropertyName("processName")] string ProcessName,
    [property: JsonPropertyName("memoryMb")] double MemoryMb,
    [property: JsonPropertyName("cpuPercent")] double? CpuPercent = null,
    [property: JsonPropertyName("windowTitle")] string? WindowTitle = null,
    [property: JsonPropertyName("isProtected")] bool IsProtected = false);

/// <summary><c>0x0041 PROCESS_LIST</c>.</summary>
public sealed record ProcessListResponse(
    [property: JsonPropertyName("requestId")] string? RequestId,
    [property: JsonPropertyName("processes")] IReadOnlyList<ProcessInfoDto> Processes);

/// <summary><c>0x0042 KILL_PROCESS</c>.</summary>
public sealed record KillProcessRequest(
    [property: JsonPropertyName("requestId")] string? RequestId,
    [property: JsonPropertyName("pid")] int Pid);

/// <summary><c>0x0043 KILL_RESULT</c>. message ∈ OK, NOT_FOUND, ACCESS_DENIED, PROTECTED_PROCESS.</summary>
public sealed record KillResultResponse(
    [property: JsonPropertyName("requestId")] string? RequestId,
    [property: JsonPropertyName("pid")] int Pid,
    [property: JsonPropertyName("success")] bool Success,
    [property: JsonPropertyName("message")] string Message);

/// <summary><c>0x0010 START_REMOTE</c> optional payload (v1.6, Student Showcase).</summary>
public static class StartRemotePayload
{
    /// <summary>
    /// True only for a JSON object whose <c>showcase</c> is the literal <c>true</c>. Empty, malformed or any other
    /// value → false (docs/01 §3: the normal label). Never throws.
    /// </summary>
    public static bool IsShowcase(byte[] payload)
    {
        if (payload.Length == 0)
        {
            return false;
        }

        try
        {
            using JsonDocument doc = JsonDocument.Parse(payload);
            return doc.RootElement.ValueKind == JsonValueKind.Object
                && doc.RootElement.TryGetProperty("showcase", out JsonElement value)
                && value.ValueKind == JsonValueKind.True;
        }
        catch (JsonException ex)
        {
            Logging.Log.Warn("Malformed START_REMOTE payload: treated as showcase=false", ex);
            return false;
        }
    }
}

/// <summary>
/// v1.18 <c>0x001C REMOTE_QUALITY</c> (S→A): <c>{"mode":"AUTO","level":2}</c>. <c>level</c> 0–4 (outside → clamped;
/// missing / not a whole JSON number → the whole packet is ignored); <c>mode</c> AUTO|HIGH|BALANCED|LOW (unknown /
/// missing / not a string → AUTO).
/// </summary>
public sealed record RemoteQualityPayload(
    [property: JsonPropertyName("mode")] string? Mode,
    [property: JsonPropertyName("level")] int? Level)
{
    /// <summary>Strict parse (never throws): false → ignore the packet (logged by the caller).</summary>
    public static bool TryRead(byte[] payload, out Remote.RemoteQualityMode mode, out int level)
    {
        mode = Remote.RemoteQualityMode.Auto;
        level = 0;
        if (payload.Length == 0)
        {
            return false;
        }

        try
        {
            using JsonDocument doc = JsonDocument.Parse(payload);
            JsonElement root = doc.RootElement;
            if (root.ValueKind != JsonValueKind.Object
                || !root.TryGetProperty("level", out JsonElement l)
                || l.ValueKind != JsonValueKind.Number
                || !l.TryGetDouble(out double d)
                || !double.IsFinite(d)
                || d != Math.Floor(d))
            {
                return false;
            }

            level = Remote.RemoteQualityProfile.ClampLevel((int)Math.Clamp(d, -1, 5));
            mode = root.TryGetProperty("mode", out JsonElement m) && m.ValueKind == JsonValueKind.String
                ? Remote.RemoteQualityModes.Parse(m.GetString())
                : Remote.RemoteQualityMode.Auto;
            return true;
        }
        catch (JsonException)
        {
            return false;
        }
    }
}

/// <summary>
/// v1.18 <c>REMOTE_INFO.quality</c> (A→S, optional): the level the Agent applies (<c>level</c>), its inputs, the frame
/// size being sent and the level's fps cap. Omitted (not null) when not streaming → old Servers see the v1.17 JSON.
/// </summary>
public sealed record RemoteQualityInfo(
    [property: JsonPropertyName("mode")] string Mode,
    [property: JsonPropertyName("level")] int Level,
    [property: JsonPropertyName("serverLevel")] int ServerLevel,
    [property: JsonPropertyName("localLevel")] int LocalLevel,
    [property: JsonPropertyName("width")] int Width,
    [property: JsonPropertyName("height")] int Height,
    [property: JsonPropertyName("maxFps")] int MaxFps)
{
    public static RemoteQualityInfo From(Remote.RemoteQualityState state, System.Drawing.Size frame, int maxFps)
        => new(Remote.RemoteQualityModes.ToWire(state.Mode), state.Level, state.ServerLevel, state.LocalLevel,
            frame.Width, frame.Height, maxFps);
}

/// <summary><c>0x0061 APP_BLOCKED</c> (v1.6). action ∈ KILLED, FAILED; timestamp = Agent local time, ISO-8601 without zone.</summary>
public sealed record AppBlockedReport(
    [property: JsonPropertyName("processName")] string ProcessName,
    [property: JsonPropertyName("windowTitle")] string WindowTitle,
    [property: JsonPropertyName("action")] string Action,
    [property: JsonPropertyName("error")] string? Error,
    [property: JsonPropertyName("timestamp")] string Timestamp)
{
    public const string Killed = "KILLED";
    public const string Failed = "FAILED";
}

/// <summary><c>0x0050 BROADCAST_START</c>.</summary>
public sealed record BroadcastStartPayload(
    [property: JsonPropertyName("group")] string? Group,
    [property: JsonPropertyName("port")] int? Port,
    [property: JsonPropertyName("senderHosts")] string[]? SenderHosts = null,
    [property: JsonPropertyName("senderPort")] int? SenderPort = null);

/// <summary><c>0x0013 INPUT_EVENT</c>.</summary>
public sealed record InputEventPayload(
    [property: JsonPropertyName("type")] string? Type,
    [property: JsonPropertyName("action")] string? Action,
    [property: JsonPropertyName("x")] double? X,
    [property: JsonPropertyName("y")] double? Y,
    [property: JsonPropertyName("btn")] int? Btn,
    [property: JsonPropertyName("delta")] int? Delta,
    [property: JsonPropertyName("code")] string? Code,
    [property: JsonPropertyName("text")] string? Text = null);

/// <summary><c>0x0014 START_THUMBNAILS</c> (v1.2). Missing fields → defaults; values are clamped by <c>ThumbnailCapturer</c>.</summary>
public sealed record StartThumbnailsPayload(
    [property: JsonPropertyName("intervalMs")] int? IntervalMs,
    [property: JsonPropertyName("width")] int? Width);

/// <summary>
/// <c>0x0034 SHOW_MESSAGE</c> (v1.2) as received. <c>durationSeconds</c> is read as a number so <c>15.0</c> is
/// accepted too; <see cref="TeacherMessage.FromPayload"/> validates and clamps.
/// </summary>
public sealed record ShowMessagePayload(
    [property: JsonPropertyName("message")] string? Message,
    [property: JsonPropertyName("from")] string? From,
    [property: JsonPropertyName("durationSeconds")] double? DurationSeconds,
    [property: JsonPropertyName("messageId")] string? MessageId = null,
    [property: JsonPropertyName("level")] string? Level = null,
    [property: JsonPropertyName("audience")] string? Audience = null); // v1.22: "ADMIN" = tin của quản trị viên

/// <summary>v1.7 <c>0x0032 REBOOT</c> / <c>0x0033 SHUTDOWN</c> optional payload: countdown, teacher, note.</summary>
public sealed record PowerPayload(
    [property: JsonPropertyName("delaySeconds")] double? DelaySeconds,
    [property: JsonPropertyName("from")] string? From,
    [property: JsonPropertyName("message")] string? Message);

/// <summary>v1.7 <c>0x0036 MESSAGE_ACK</c> (A→S): the student pressed "Đã hiểu".</summary>
public sealed record MessageAckPayload([property: JsonPropertyName("messageId")] string MessageId);

/// <summary>v1.7 message level (docs/01 §3 <c>SHOW_MESSAGE.level</c>).</summary>
public enum MessageLevel
{
    Info,
    Warning,
    Urgent,
}

/// <summary>
/// A validated <c>SHOW_MESSAGE</c> ready to display (docs/01 §3 <c>0x0034</c>). v1.7: <see cref="MessageId"/> (→ "Đã hiểu"
/// sends <c>MESSAGE_ACK</c>), <see cref="Level"/> (URGENT stays until acknowledged), and <see cref="PowerAction"/> for the
/// reboot / shutdown countdown, which reuses the same popup.
/// </summary>
public sealed record TeacherMessage(string Message, string From, int DurationSeconds, string? MessageId = null,
    MessageLevel Level = MessageLevel.Info, string? PowerAction = null, bool FromAdmin = false)
{
    /// <summary>v1.22: SHOW_MESSAGE.audience value of an administrator's message (own conversation, docs/01 §3).</summary>
    public const string AdminAudience = "ADMIN";

    /// <summary>v1.22: who sent it, for titles – the administrator or the manager term (giảng viên / người quản lý).</summary>
    public string Sender => FromAdmin ? Core.AgentTerms.AdminLabel : Core.AgentTerms.Current.Manager;

    public const int MaxMessageIdLength = 40;
    public const int MaxPowerDelaySeconds = 600;
    public const string RebootAction = "REBOOT";
    public const string ShutdownAction = "SHUTDOWN";
    public const string LogoffAction = "LOGOFF"; // v1.19

    public bool IsPower => PowerAction != null;

    /// <summary>URGENT messages never auto-close and have no ✕: the student must press "Đã hiểu".</summary>
    public bool RequiresAck => !IsPower && Level == MessageLevel.Urgent;

    public bool AutoCloses => !RequiresAck;

    /// <summary>A messageId was given → the button reads "Đã hiểu" and clicking it sends MESSAGE_ACK.</summary>
    public bool CanAck => !IsPower && MessageId != null;

    public string Title => PowerAction switch
    {
        RebootAction => "Máy sắp khởi động lại",
        ShutdownAction => "Máy sắp tắt",
        LogoffAction => "Máy sắp đăng xuất",
        _ => Level switch
        {
            MessageLevel.Urgent => $"Thông báo khẩn từ {Sender}",
            MessageLevel.Warning => $"Nhắc nhở từ {Sender}",
            _ => $"Thông báo từ {Sender}",
        },
    };

    public string ButtonText => CanAck || IsPower ? "Đã hiểu" : "Đóng";

    /// <summary>Footer next to the button for <paramref name="remainingSeconds"/> left.</summary>
    public string FooterText(int remainingSeconds)
    {
        if (IsPower)
        {
            string what = PowerAction switch
            {
                RebootAction => "Khởi động lại",
                LogoffAction => "Đăng xuất",
                _ => "Tắt máy",
            };
            return $"{what} sau {remainingSeconds / 60:00}:{remainingSeconds % 60:00} – lưu bài ngay";
        }

        return RequiresAck ? $"Bấm “Đã hiểu” để xác nhận với {Core.AgentTerms.Current.Manager}" : $"Tự đóng sau {remainingSeconds} giây";
    }

    public static MessageLevel ParseLevel(string? level) => level?.Trim().ToUpperInvariant() switch
    {
        "URGENT" => MessageLevel.Urgent,
        "WARNING" => MessageLevel.Warning,
        _ => MessageLevel.Info,
    };

    /// <summary>messageId kept only when it is short printable ASCII (it is echoed back to the server).</summary>
    public static string? CleanMessageId(string? id)
    {
        if (string.IsNullOrWhiteSpace(id))
        {
            return null;
        }

        string t = id.Trim();
        return t.Length <= MaxMessageIdLength && t.All(c => c is >= '!' and <= '~') ? t : null;
    }

    /// <summary>
    /// v1.7 reboot / shutdown countdown popup: delay clamped to 0–600 s (the popup shows at least 5 s), note defaults
    /// to "Hãy lưu bài làm ngay.", <paramref name="action"/> = <see cref="RebootAction"/>, <see cref="ShutdownAction"/>
    /// or (v1.19) <see cref="LogoffAction"/>.
    /// </summary>
    public static TeacherMessage ForPower(string action, PowerPayload? payload)
    {
        string note = Clean(payload?.Message, MaxMessageLength, keepLineBreaks: true);
        string from = Clean(payload?.From, MaxFromLength, keepLineBreaks: false);
        return new TeacherMessage(note.Length == 0 ? "Hãy lưu bài làm ngay, máy sẽ tự đóng mọi ứng dụng." : note,
            from.Length == 0 ? DefaultFrom : from, Math.Max(MinDurationSeconds, PowerDelaySeconds(payload)), null,
            MessageLevel.Urgent, action);
    }

    /// <summary>Delay for <c>shutdown /t</c>: missing → 5 s (pre-v1.7 behaviour), clamped to 0–600.</summary>
    public static int PowerDelaySeconds(PowerPayload? payload)
    {
        if (payload?.DelaySeconds is not { } d || double.IsNaN(d))
        {
            return 5;
        }

        return (int)Math.Clamp(Math.Round(d, MidpointRounding.AwayFromZero), 0, MaxPowerDelaySeconds);
    }

    public const int MaxMessageLength = 500;
    public const int MaxFromLength = 100;
    public const int MinDurationSeconds = 5;
    public const int MaxDurationSeconds = 120;
    public const int DefaultDurationSeconds = 15;
    /// <summary>v1.7: the configured manager word ("Người quản lý", "Giảng viên"…).</summary>
    public static string DefaultFrom => Core.AgentTerms.Current.ManagerCap;

    /// <summary>
    /// Null when there is nothing to show (no payload / empty <c>message</c>). Over-long text is truncated,
    /// control characters other than line breaks are removed, <c>durationSeconds</c> is clamped to 5–120
    /// (missing → 15), an empty <c>from</c> becomes "Giáo viên".
    /// </summary>
    public static TeacherMessage? FromPayload(ShowMessagePayload? payload)
    {
        string message = Clean(payload?.Message, MaxMessageLength, keepLineBreaks: true);
        if (message.Length == 0)
        {
            return null;
        }

        string from = Clean(payload!.From, MaxFromLength, keepLineBreaks: false);
        return new TeacherMessage(message, from.Length == 0 ? DefaultFrom : from, ClampDuration(payload.DurationSeconds),
            CleanMessageId(payload.MessageId), ParseLevel(payload.Level),
            FromAdmin: string.Equals(payload.Audience?.Trim(), AdminAudience, StringComparison.OrdinalIgnoreCase));
    }

    public static int ClampDuration(double? seconds)
    {
        if (seconds is not { } s || double.IsNaN(s))
        {
            return DefaultDurationSeconds;
        }

        return (int)Math.Clamp(Math.Round(s, MidpointRounding.AwayFromZero), MinDurationSeconds, MaxDurationSeconds);
    }

    private static string Clean(string? text, int maxLength, bool keepLineBreaks)
    {
        if (string.IsNullOrWhiteSpace(text))
        {
            return string.Empty;
        }

        var sb = new System.Text.StringBuilder(text.Length);
        foreach (char c in text.Replace("\r\n", "\n").Replace('\r', '\n'))
        {
            if (c == '\n')
            {
                sb.Append(keepLineBreaks ? '\n' : ' ');
            }
            else if (c == '\t')
            {
                sb.Append(' ');
            }
            else if (!char.IsControl(c))
            {
                sb.Append(c);
            }
        }

        string cleaned = sb.ToString().Trim();
        if (cleaned.Length > maxLength)
        {
            int cut = maxLength;
            if (char.IsHighSurrogate(cleaned[cut - 1]))
            {
                cut--; // never split a surrogate pair
            }

            cleaned = cleaned[..cut].TrimEnd();
        }

        return cleaned;
    }
}

/// <summary>
/// v1.8 <c>0x0080 STUDENT_JOIN</c> (A→S, docs/01 §3). Only the fields of the chosen <c>mode</c> are written:
/// PIN {mode, studentCode, pin}; ACTIVATE {mode, studentCode, activationCode, pin}; CODE {mode, roomCode, studentCode,
/// fullName}. Build with <see cref="ForPin"/> / <see cref="ForActivate"/> / <see cref="ForCode"/>.
/// The PIN only travels in this packet: the Agent never stores it.
/// </summary>
public sealed record StudentJoinRequest(
    [property: JsonPropertyName("mode")] string Mode,
    [property: JsonPropertyName("roomCode"), JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)] string? RoomCode,
    [property: JsonPropertyName("studentCode")] string StudentCode,
    [property: JsonPropertyName("activationCode"), JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)] string? ActivationCode,
    [property: JsonPropertyName("pin"), JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)] string? Pin,
    [property: JsonPropertyName("fullName"), JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)] string? FullName)
{
    public const string ModePin = "PIN";
    public const string ModeActivate = "ACTIVATE";
    public const string ModeCode = "CODE";

    public static StudentJoinRequest ForPin(string studentCode, string pin)
        => new(ModePin, null, studentCode, null, pin, null);

    public static StudentJoinRequest ForActivate(string studentCode, string activationCode, string pin)
        => new(ModeActivate, null, studentCode, activationCode, pin, null);

    public static StudentJoinRequest ForCode(string roomCode, string studentCode, string fullName)
        => new(ModeCode, roomCode, studentCode, null, null, fullName);

    /// <summary>Never log the PIN.</summary>
    public override string ToString() => $"STUDENT_JOIN {Mode} {StudentCode}";
}

/// <summary>v1.8 <c>STUDENT_STATUS.session</c>: the open session of this machine's room.</summary>
public sealed record StudentSessionDto(
    [property: JsonPropertyName("id")] long? Id,
    [property: JsonPropertyName("title")] string? Title,
    [property: JsonPropertyName("className")] string? ClassName,
    [property: JsonPropertyName("teacher")] string? Teacher);

/// <summary>v1.8 <c>STUDENT_STATUS.student</c>.</summary>
public sealed record StudentDto(
    [property: JsonPropertyName("code")] string? Code,
    [property: JsonPropertyName("name")] string? Name);

/// <summary>
/// v1.8 <c>0x0081 STUDENT_STATUS</c> as received (S→A). Validated / sanitised by <c>Core.StudentStatus.FromPayload</c>;
/// <c>retryAfterSeconds</c> is read as a number so <c>30.0</c> is accepted too.
/// </summary>
public sealed record StudentStatusPayload(
    [property: JsonPropertyName("state")] string? State,
    [property: JsonPropertyName("session")] StudentSessionDto? Session,
    [property: JsonPropertyName("student")] StudentDto? Student,
    [property: JsonPropertyName("error")] string? Error,
    [property: JsonPropertyName("retryAfterSeconds")] double? RetryAfterSeconds);

/// <summary>System.Text.Json is culture-invariant, so numbers always use '.' (task 2.2 AC on vi-VN Windows).</summary>
public static class ProtocolJson
{
    public static readonly JsonSerializerOptions Options = new()
    {
        Encoder = JavaScriptEncoder.Create(UnicodeRanges.All),
        DefaultIgnoreCondition = JsonIgnoreCondition.Never,
        NumberHandling = JsonNumberHandling.AllowReadingFromString,
    };

    public static byte[] Serialize<T>(T value) => JsonSerializer.SerializeToUtf8Bytes(value, Options);

    /// <summary>Parses a payload; empty payload → null. Throws <see cref="JsonException"/> on bad JSON.</summary>
    public static T? Parse<T>(byte[] payload) where T : class
        => payload.Length == 0 ? null : JsonSerializer.Deserialize<T>(payload, Options);

    /// <summary>Parses a payload; returns null (never throws) on empty or malformed JSON (docs/01 §2 rule: WARN + ignore).</summary>
    public static T? TryParse<T>(byte[] payload, string what) where T : class
    {
        try
        {
            return Parse<T>(payload);
        }
        catch (JsonException ex)
        {
            Logging.Log.Warn($"Malformed {what} payload ignored", ex);
            return null;
        }
    }
}
