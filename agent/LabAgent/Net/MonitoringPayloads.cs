using System.Text.Json;
using System.Text.Json.Serialization;

namespace LabAgent.Net;

/// <summary>
/// v1.12 <c>METRICS_REPORT.activeApp</c> (docs/01 §3 0x0003): the foreground window. <c>process</c> ≤ 80 chars
/// (<c>null</c> when the name cannot be read – access denied), <c>title</c> ≤ 200 chars.
/// </summary>
public sealed record ActiveAppDto(
    [property: JsonPropertyName("process")] string? Process,
    [property: JsonPropertyName("title")] string Title)
{
    public const int MaxProcessLength = 80;
    public const int MaxTitleLength = 200;

    /// <summary>Cleans (control characters removed, trimmed) and cuts both fields; blank process → null.</summary>
    public static ActiveAppDto Create(string? process, string? title)
    {
        string p = ChatText.Clean(process, MaxProcessLength, keepLineBreaks: false);
        return new ActiveAppDto(p.Length == 0 ? null : p, ChatText.Clean(title, MaxTitleLength, keepLineBreaks: false));
    }
}

/// <summary>
/// v1.12: wrapper so <c>activeApp</c> can be written as a literal <c>null</c> ("no foreground window / Windows lock
/// screen") while a missing wrapper (old code paths, tests) omits the field entirely ("unknown", docs/01 §3).
/// </summary>
[JsonConverter(typeof(ActiveAppFieldConverter))]
public sealed record ActiveAppField(ActiveAppDto? Value);

/// <summary>Writes <see cref="ActiveAppField.Value"/> or <c>null</c>; reading is supported for tests / tools.</summary>
public sealed class ActiveAppFieldConverter : JsonConverter<ActiveAppField>
{
    public override bool HandleNull => true;

    public override ActiveAppField? Read(ref Utf8JsonReader reader, Type typeToConvert, JsonSerializerOptions options)
        => new(reader.TokenType == JsonTokenType.Null ? null : JsonSerializer.Deserialize<ActiveAppDto>(ref reader, options));

    public override void Write(Utf8JsonWriter writer, ActiveAppField value, JsonSerializerOptions options)
    {
        if (value?.Value == null)
        {
            writer.WriteNullValue();
            return;
        }

        JsonSerializer.Serialize(writer, value.Value, options);
    }
}

/// <summary>One display in <c>0x0017 REMOTE_INFO</c> (v1.12). Width / height in physical pixels.</summary>
public sealed record MonitorDto(
    [property: JsonPropertyName("index")] int Index,
    [property: JsonPropertyName("name")] string Name,
    [property: JsonPropertyName("width")] int Width,
    [property: JsonPropertyName("height")] int Height,
    [property: JsonPropertyName("primary")] bool Primary);

/// <summary><c>0x0017 REMOTE_INFO</c> (A→S, v1.12): every display (primary first) + the one being streamed.
/// v1.18: + optional <c>quality</c> while streaming (left out of the JSON when null).</summary>
public sealed record RemoteInfoPayload(
    [property: JsonPropertyName("monitors")] IReadOnlyList<MonitorDto> Monitors,
    [property: JsonPropertyName("current")] int Current,
    [property: JsonPropertyName("quality"), JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)]
    RemoteQualityInfo? Quality = null);

/// <summary><c>0x0018 REMOTE_MONITOR</c> (S→A, v1.12): <c>{"index":1}</c>.</summary>
public sealed record RemoteMonitorPayload([property: JsonPropertyName("index")] int? Index);

/// <summary><c>0x0019 CLIPBOARD_SET</c> (S→A, v1.12).</summary>
public sealed record ClipboardSetPayload([property: JsonPropertyName("text")] string? Text);

/// <summary><c>0x001A CLIPBOARD_GET</c> (S→A, v1.12).</summary>
public sealed record ClipboardGetPayload([property: JsonPropertyName("requestId")] string? RequestId);

/// <summary><c>0x001B CLIPBOARD_DATA</c> (A→S, v1.12): reply to <c>CLIPBOARD_GET</c>; text ≤ 65 536 chars.</summary>
public sealed record ClipboardDataPayload(
    [property: JsonPropertyName("requestId")] string? RequestId,
    [property: JsonPropertyName("text")] string Text,
    [property: JsonPropertyName("truncated")] bool Truncated)
{
    public const int MaxTextLength = 65536;

    /// <summary>Null text → "" (no text on the clipboard / not allowed); longer than 65 536 → cut, <c>truncated</c>.</summary>
    public static ClipboardDataPayload Create(string? requestId, string? text)
    {
        (string t, bool truncated) = Truncate(text);
        return new ClipboardDataPayload(requestId, t, truncated);
    }

    /// <summary>Cuts to <see cref="MaxTextLength"/> without splitting a surrogate pair. Pure.</summary>
    public static (string Text, bool Truncated) Truncate(string? text)
    {
        if (string.IsNullOrEmpty(text))
        {
            return (string.Empty, false);
        }

        if (text.Length <= MaxTextLength)
        {
            return (text, false);
        }

        int cut = MaxTextLength;
        if (char.IsHighSurrogate(text[cut - 1]))
        {
            cut--;
        }

        return (text[..cut], true);
    }
}

/// <summary>
/// <c>0x00A0 USB_EVENT</c> (A→S, v1.12). <c>action</c> ∈ INSERT / REMOVE; <c>name</c> ≤ 120; <c>vid</c>/<c>pid</c>
/// 4 upper-case hex digits or <c>null</c>; <c>instanceId</c> ≤ 200.
/// </summary>
public sealed record UsbEventPayload(
    [property: JsonPropertyName("action")] string Action,
    [property: JsonPropertyName("deviceClass")] string DeviceClass,
    [property: JsonPropertyName("name")] string Name,
    [property: JsonPropertyName("vid")] string? Vid,
    [property: JsonPropertyName("pid")] string? Pid,
    [property: JsonPropertyName("instanceId")] string InstanceId)
{
    public const string Insert = "INSERT";
    public const string Remove = "REMOVE";
    public const int MaxNameLength = 120;
    public const int MaxInstanceIdLength = 200;

    public static UsbEventPayload Create(string action, string deviceClass, string? name, string? vid, string? pid, string? instanceId)
    {
        string n = ChatText.Clean(name, MaxNameLength, keepLineBreaks: false);
        string id = (instanceId ?? string.Empty).Trim();
        if (id.Length > MaxInstanceIdLength)
        {
            id = id[..MaxInstanceIdLength];
        }

        return new UsbEventPayload(action, deviceClass, n.Length == 0 ? "Thiết bị USB" : n, vid, pid, id);
    }
}
