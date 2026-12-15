using System.Text.Json;
using System.Text.Json.Serialization;
using LabAgent.Logging;

namespace LabAgent.Core;

/// <summary>
/// v1.7 "Môi trường sử dụng" (docs/01 §3 <c>HANDSHAKE_RESP.terms</c>, opcode <c>0x0070 SET_TERMS</c>): the words the
/// workstation shows for the roles and activities, so the same system works for a school ("giảng viên / sinh viên"),
/// a company ("quản lý / nhân viên") or anything else. Stored lower-case; <see cref="Cap"/> for sentence starts.
/// The last set received is cached in %LOCALAPPDATA%\HybridLabMaster\terms.json so texts are right even before the
/// first connection. Thread-safe (immutable record swapped atomically).
/// </summary>
public sealed record AgentTerms(
    [property: JsonPropertyName("preset")] string Preset,
    [property: JsonPropertyName("manager")] string Manager,
    [property: JsonPropertyName("user")] string User,
    [property: JsonPropertyName("session")] string Session,
    [property: JsonPropertyName("exam")] string Exam,
    [property: JsonPropertyName("userCode")] string UserCode)
{
    public const int MaxLength = 40;

    public static readonly AgentTerms General = new("GENERAL", "người quản lý", "người dùng", "phiên làm việc", "bài kiểm tra", "mã người dùng");

    private static volatile AgentTerms _current = General;

    public static AgentTerms Current => _current;

    /// <summary>Raised (any thread) after <see cref="Apply"/> changed the set.</summary>
    public static event Action? Changed;

    public string ManagerCap => Cap(Manager);

    /// <summary>v1.22: the administrator (own conversation, tray "Nhắn quản trị viên…") – not part of the terminology presets.</summary>
    public const string AdminLabel = "quản trị viên";
    public string UserCap => Cap(User);
    public string SessionCap => Cap(Session);
    public string ExamCap => Cap(Exam);
    public string UserCodeCap => Cap(UserCode);

    public static string Cap(string s) => string.IsNullOrEmpty(s) ? s : char.ToUpperInvariant(s[0]) + s[1..];

    /// <summary>Pure: a received set with every field 1–40 chars and no control characters, else null (ignored).</summary>
    public static AgentTerms? Validate(AgentTerms? t)
    {
        if (t == null)
        {
            return null;
        }

        string?[] fields = [t.Manager, t.User, t.Session, t.Exam, t.UserCode];
        if (fields.Any(f => string.IsNullOrWhiteSpace(f) || f.Trim().Length > MaxLength || f.Any(char.IsControl)))
        {
            return null;
        }

        static string Low(string s)
        {
            s = s.Trim();
            return char.ToLowerInvariant(s[0]) + s[1..];
        }

        return new AgentTerms(string.IsNullOrWhiteSpace(t.Preset) ? "CUSTOM" : t.Preset.Trim(), Low(t.Manager), Low(t.User),
            Low(t.Session), Low(t.Exam), Low(t.UserCode));
    }

    /// <summary>Applies a set from the server (invalid → ignored, current kept). Returns true when it changed.</summary>
    public static bool Apply(AgentTerms? received, bool persist = true)
    {
        AgentTerms? t = Validate(received);
        if (t == null || t == _current)
        {
            return false;
        }

        _current = t;
        Log.Info($"Terminology: {t.Preset} ({t.Manager} / {t.User} / {t.Session} / {t.Exam})");
        if (persist)
        {
            Save(t);
        }

        try
        {
            Changed?.Invoke();
        }
        catch (Exception ex)
        {
            Log.Warn("Terminology change handler failed", ex);
        }

        return true;
    }

    /// <summary>Startup: restore the last set received (missing / broken file → General).</summary>
    public static void LoadCached()
    {
        try
        {
            string path = CachePath();
            if (File.Exists(path))
            {
                Apply(JsonSerializer.Deserialize<AgentTerms>(File.ReadAllText(path)), persist: false);
            }
        }
        catch (Exception ex)
        {
            Log.Warn("Cached terminology unreadable (using defaults)", ex);
        }
    }

    /// <summary>Tests only: back to the default set without touching the cache file.</summary>
    internal static void ResetForTests() => _current = General;

    private static void Save(AgentTerms t)
    {
        try
        {
            string path = CachePath();
            Directory.CreateDirectory(Path.GetDirectoryName(path)!);
            File.WriteAllText(path, JsonSerializer.Serialize(t));
        }
        catch (Exception ex)
        {
            Log.Warn("Cannot cache terminology", ex);
        }
    }

    private static string CachePath()
        => Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "HybridLabMaster", "terms.json");
}
