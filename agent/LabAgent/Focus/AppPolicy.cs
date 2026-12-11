using System.Text;
using System.Text.Json;
using System.Text.RegularExpressions;
using LabAgent.Logging;

namespace LabAgent.Focus;

/// <summary><c>APP_POLICY.mode</c> (docs/01 §3 <c>0x0060</c>).</summary>
public enum AppPolicyMode
{
    Off,
    Blacklist,
    Whitelist,
}

/// <summary>
/// A validated focus-mode policy (docs/04 §13). <see cref="Processes"/> holds lower-case executable names
/// (<c>zalo.exe</c>) that passed the docs/01 regex; the set is case-insensitive.
/// </summary>
public sealed class AppPolicy
{
    public const int MaxProcesses = 200;
    public const int MaxMessageLength = 200;

    /// <summary>docs/01 §3 <c>0x0060</c>: lower case, <c>.exe</c> suffix, 1–60 characters before it.</summary>
    private static readonly Regex NamePattern = new(@"^[a-z0-9._+ -]{1,60}\.exe$",
        RegexOptions.CultureInvariant | RegexOptions.Compiled);

    public static readonly AppPolicy Off = new(AppPolicyMode.Off, Array.Empty<string>(), null);

    public AppPolicy(AppPolicyMode mode, IEnumerable<string> processes, string? message)
    {
        Mode = mode;
        Processes = new HashSet<string>(processes, StringComparer.OrdinalIgnoreCase);
        Message = message;
    }

    public AppPolicyMode Mode { get; }

    public IReadOnlySet<string> Processes { get; }

    /// <summary>Teacher's message shown in the balloon (≤ 200 chars) or null.</summary>
    public string? Message { get; }

    public override string ToString() => $"{Mode.ToString().ToUpperInvariant()} ({Processes.Count} app(s))";

    /// <summary>
    /// Trim + lower case, then the docs/01 regex. Returns null for anything else (paths, wildcards, missing
    /// <c>.exe</c>, too long…): the Agent filters bad entries itself even though the Server normalises them.
    /// </summary>
    public static string? NormalizeName(string? raw)
    {
        if (string.IsNullOrWhiteSpace(raw))
        {
            return null;
        }

        string name = raw.Trim().ToLowerInvariant();
        return NamePattern.IsMatch(name) ? name : null;
    }

    /// <summary>
    /// Parses an <c>APP_POLICY</c> payload. Null (caller logs WARN and ignores the packet, docs/01 §2) when the payload
    /// is empty, not a JSON object, or has a missing / unknown <c>mode</c>. Bad <c>processes</c> entries are dropped,
    /// duplicates removed, at most 200 kept. A BLACKLIST / WHITELIST that ends up with no valid name is turned into
    /// OFF: an empty whitelist would close every windowed application (fail-open, never lock the student out).
    /// Never throws.
    /// </summary>
    public static AppPolicy? Parse(byte[] payload)
    {
        if (payload.Length == 0)
        {
            return null;
        }

        try
        {
            using JsonDocument doc = JsonDocument.Parse(payload);
            JsonElement root = doc.RootElement;
            if (root.ValueKind != JsonValueKind.Object
                || !root.TryGetProperty("mode", out JsonElement modeElement)
                || modeElement.ValueKind != JsonValueKind.String)
            {
                return null;
            }

            AppPolicyMode mode;
            switch (modeElement.GetString()?.Trim().ToUpperInvariant())
            {
                case "OFF":
                    return Off;
                case "BLACKLIST":
                    mode = AppPolicyMode.Blacklist;
                    break;
                case "WHITELIST":
                    mode = AppPolicyMode.Whitelist;
                    break;
                default:
                    return null;
            }

            var names = new List<string>();
            var seen = new HashSet<string>(StringComparer.Ordinal);
            int dropped = 0;
            if (root.TryGetProperty("processes", out JsonElement list) && list.ValueKind == JsonValueKind.Array)
            {
                foreach (JsonElement item in list.EnumerateArray())
                {
                    string? name = item.ValueKind == JsonValueKind.String ? NormalizeName(item.GetString()) : null;
                    if (name == null)
                    {
                        dropped++;
                        continue;
                    }

                    if (names.Count < MaxProcesses && seen.Add(name))
                    {
                        names.Add(name);
                    }
                }
            }

            if (dropped > 0)
            {
                Log.Warn($"APP_POLICY: {dropped} invalid process name(s) ignored");
            }

            if (names.Count == 0)
            {
                Log.Warn($"APP_POLICY {mode.ToString().ToUpperInvariant()} without any valid process name: treated as OFF");
                return Off;
            }

            string? message = root.TryGetProperty("message", out JsonElement m) && m.ValueKind == JsonValueKind.String
                ? CleanMessage(m.GetString())
                : null;
            return new AppPolicy(mode, names, message);
        }
        catch (JsonException ex)
        {
            Log.Warn("Malformed APP_POLICY payload ignored", ex);
            return null;
        }
    }

    /// <summary>Single line, control characters removed, ≤ 200 chars (no split surrogate pair); blank → null.</summary>
    public static string? CleanMessage(string? text)
    {
        if (string.IsNullOrWhiteSpace(text))
        {
            return null;
        }

        var sb = new StringBuilder(text.Length);
        foreach (char c in text)
        {
            if (c is '\r' or '\n' or '\t')
            {
                sb.Append(' ');
            }
            else if (!char.IsControl(c))
            {
                sb.Append(c);
            }
        }

        string cleaned = sb.ToString().Trim();
        if (cleaned.Length > MaxMessageLength)
        {
            int cut = MaxMessageLength;
            if (char.IsHighSurrogate(cleaned[cut - 1]))
            {
                cut--;
            }

            cleaned = cleaned[..cut].TrimEnd();
        }

        return cleaned.Length == 0 ? null : cleaned;
    }
}

/// <summary>
/// Processes the focus mode never closes, whatever the policy says (docs/04 §13): Windows shell / session processes
/// and the Agent itself (also matched by PID and by its own executable name at runtime).
/// </summary>
public static class ProtectedProcesses
{
    /// <summary>Executable names without <c>.exe</c>, compared case-insensitively.</summary>
    public static readonly IReadOnlySet<string> Names = new HashSet<string>(StringComparer.OrdinalIgnoreCase)
    {
        "system", "idle", "registry", "memory compression", "secure system", "smss", "csrss", "wininit", "winlogon",
        "services", "lsass", "svchost", "dwm", "explorer", "sihost", "ctfmon", "conhost", "fontdrvhost",
        "runtimebroker", "taskhostw", "searchhost", "searchapp", "searchui", "startmenuexperiencehost",
        "shellexperiencehost", "textinputhost", "applicationframehost", "securityhealthsystray", "dllhost",
        "audiodg", "smartscreen", "lockapp", "logonui", "userinit", "consent", "labagent",
        // Windows helpers of the user's session that Windows itself (re)starts on demand: killing them during the exam
        // lockdown only made them respawn and be reported again and again as TOOL_BLOCKED ("Mở X trong giờ thi").
        "backgroundtaskhost", "shellhost", "systemsettingsbroker", "useroobebroker", "credentialuibroker", "pickerhost",
        "comppkgsrv", "searchprotocolhost", "searchfilterhost", "werfault", "wermgr", "widgets", "widgetservice",
    };

    /// <summary>
    /// True for PID 0–4 (Idle / System), the Agent's own PID, a protected name or the Agent's own executable name.
    /// <paramref name="processName"/> may carry the <c>.exe</c> suffix or not.
    /// </summary>
    public static bool IsProtected(string processName, int pid, int ownPid, string? ownName)
    {
        if (pid <= 4 || pid == ownPid)
        {
            return true;
        }

        string bare = StripExe(processName);
        if (bare.Length == 0 || Names.Contains(bare))
        {
            return true;
        }

        return !string.IsNullOrEmpty(ownName) && string.Equals(bare, StripExe(ownName), StringComparison.OrdinalIgnoreCase);
    }

    public static string StripExe(string name)
    {
        string trimmed = name.Trim();
        return trimmed.EndsWith(".exe", StringComparison.OrdinalIgnoreCase) ? trimmed[..^4] : trimmed;
    }
}
