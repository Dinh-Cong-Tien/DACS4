using System.Globalization;

namespace LabAgent.Config;

/// <summary>
/// Command-line overrides of <c>appsettings.json</c> (docs/04 §0): <c>--server &lt;host&gt;[:port]</c>
/// (<c>--server auto</c> forces discovery; IPv4 / host name only) and <c>--room &lt;id&gt;</c>; both also accept
/// <c>--name=value</c>. Precedence: command line &gt; appsettings.json &gt; built-in defaults.
/// Unknown arguments (<c>--test-lock</c>, <c>--preview-*</c>...) are ignored here. Invalid values are reported in
/// <see cref="Errors"/> and ignored — never a crash.
/// </summary>
public sealed class CommandLineOptions
{
    public string? ServerHost { get; private set; }

    public int? ServerPort { get; private set; }

    public int? RoomId { get; private set; }

    public List<string> Errors { get; } = new();

    /// <summary>
    /// v1.8.6 <c>--app-mode</c>: bật "chế độ ứng dụng" (docs/04 §0b – khay hệ thống có "Thoát") mà không sửa
    /// appsettings.json. <c>scripts\run_agent.bat</c> luôn truyền cờ này; bản cài phòng lab không truyền.
    /// </summary>
    public bool AppMode { get; private set; }

    public static CommandLineOptions Parse(IReadOnlyList<string> args)
    {
        var o = new CommandLineOptions();
        for (int i = 0; i < args.Count; i++)
        {
            string arg = args[i].Trim();
            if (string.Equals(arg, "--app-mode", StringComparison.OrdinalIgnoreCase))
            {
                o.AppMode = true;
            }
            else if (TrySplit(arg, "--server", args, ref i, out string? serverValue, o))
            {
                if (serverValue != null)
                {
                    o.ApplyServer(serverValue);
                }
            }
            else if (TrySplit(arg, "--room", args, ref i, out string? roomValue, o) && roomValue != null)
            {
                if (int.TryParse(roomValue, NumberStyles.None, CultureInfo.InvariantCulture, out int room) && room > 0)
                {
                    o.RoomId = room;
                }
                else
                {
                    o.Errors.Add($"--room: '{roomValue}' is not a positive integer");
                }
            }
        }

        return o;
    }

    /// <summary>Copies the overrides into <paramref name="settings"/>.</summary>
    public void ApplyTo(AgentSettings settings)
    {
        if (ServerHost != null)
        {
            settings.ServerHost = ServerHost;
        }

        if (ServerPort != null)
        {
            settings.ServerPort = ServerPort.Value;
        }

        if (RoomId != null)
        {
            settings.RoomId = RoomId.Value;
        }

        if (AppMode)
        {
            settings.AppMode = true; // chỉ bật, không bao giờ tắt chế độ ứng dụng đã ghi trong appsettings.json
        }
    }

    private static bool TrySplit(string arg, string name, IReadOnlyList<string> args, ref int i, out string? value, CommandLineOptions o)
    {
        value = null;
        if (string.Equals(arg, name, StringComparison.OrdinalIgnoreCase))
        {
            if (i + 1 < args.Count && !args[i + 1].StartsWith("--", StringComparison.Ordinal))
            {
                value = args[++i].Trim();
            }
            else
            {
                o.Errors.Add($"{name}: missing value");
            }

            return true;
        }

        if (arg.StartsWith(name + "=", StringComparison.OrdinalIgnoreCase))
        {
            value = arg[(name.Length + 1)..].Trim();
            if (value.Length == 0)
            {
                o.Errors.Add($"{name}: missing value");
                value = null;
            }

            return true;
        }

        return false;
    }

    private void ApplyServer(string value)
    {
        if (!TryParseServer(value, out string host, out int? port, out string error))
        {
            Errors.Add("--server: " + error);
            return;
        }

        ServerPort = port ?? ServerPort;
        ServerHost = host;
    }

    /// <summary>
    /// Parses <c>host[:port]</c> (also used for <c>ServerHost</c> in appsettings.json). <c>host</c> is an IPv4 address,
    /// a DNS name or <c>auto</c>. IPv6 is rejected with a clear message: the agent's TCP client, the server's listener
    /// and the multicast broadcast are IPv4-only (an IPv6 host could never connect).
    /// </summary>
    public static bool TryParseServer(string? value, out string host, out int? port, out string error)
    {
        host = string.Empty;
        port = null;
        value = value?.Trim() ?? string.Empty;
        if (value.Length == 0)
        {
            error = "empty value";
            return false;
        }

        if (value.StartsWith('[') || value.IndexOf(':') != value.LastIndexOf(':'))
        {
            error = $"'{value}' looks like an IPv6 address; LabMaster uses IPv4 only (give the server's IPv4 address or name)";
            return false;
        }

        string hostPart = value;
        string? portText = null;
        int colon = value.IndexOf(':');
        if (colon >= 0)
        {
            hostPart = value[..colon].Trim();
            portText = value[(colon + 1)..].Trim();
        }

        if (hostPart.Length == 0)
        {
            error = $"'{value}' has no host";
            return false;
        }

        if (!AgentSettings.IsAutoHost(hostPart) && !IsValidHostName(hostPart))
        {
            error = $"'{hostPart}' is not a valid IPv4 address or host name";
            return false;
        }

        if (portText != null)
        {
            if (!int.TryParse(portText, NumberStyles.None, CultureInfo.InvariantCulture, out int p) || p is < 1 or > 65535)
            {
                error = $"invalid port '{portText}'";
                return false;
            }

            port = p;
        }

        host = hostPart;
        error = string.Empty;
        return true;
    }

    /// <summary>IPv4 literal or DNS / NetBIOS name: labels of letters, digits, '-', '_' (≤ 63 chars, ≤ 253 total).</summary>
    private static bool IsValidHostName(string host)
    {
        if (host.Length > 253)
        {
            return false;
        }

        foreach (string label in host.TrimEnd('.').Split('.'))
        {
            if (label.Length is 0 or > 63 || label.StartsWith('-') || label.EndsWith('-')
                || !label.All(c => char.IsLetterOrDigit(c) || c is '-' or '_'))
            {
                return false;
            }
        }

        return true;
    }
}
