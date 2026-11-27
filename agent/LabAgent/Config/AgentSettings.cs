using System.Text.Json;
using LabAgent.Logging;

namespace LabAgent.Config;

/// <summary><c>appsettings.json</c> next to LabAgent.exe (docs/04 §0).</summary>
public sealed class AgentSettings
{
    public const string FileName = "appsettings.json";

    /// <summary>The value that turns on UDP server discovery (docs/04 §1a). Empty also means auto.</summary>
    public const string AutoHost = "auto";

    /// <summary>Server IP / host name, or <c>"auto"</c> (default) to find the server by UDP discovery.</summary>
    public string ServerHost { get; set; } = AutoHost;

    public int ServerPort { get; set; } = 8888;

    public string SecretToken { get; set; } = string.Empty;

    public int RoomId { get; set; } = 1;

    public string MulticastGroup { get; set; } = "239.255.42.99";

    public int MulticastPort { get; set; } = 5005;

    /// <summary>UDP port of the server's discovery responder (only used when <see cref="ServerHost"/> is auto).</summary>
    public int DiscoveryPort { get; set; } = 8889;

    /// <summary>
    /// v1.8.2 "chế độ ứng dụng" (docs/04 §0b): the user opens the agent from a shortcut and may quit it from the tray
    /// ("Thoát") unless locked / in an exam / watching a broadcast. false (default) = lab mode: auto-start, no exit.
    /// </summary>
    public bool AppMode { get; set; }

    /// <summary>True when <paramref name="host"/> is empty or "auto" (case-insensitive).</summary>
    public static bool IsAutoHost(string? host)
        => string.IsNullOrWhiteSpace(host) || string.Equals(host.Trim(), AutoHost, StringComparison.OrdinalIgnoreCase);

    /// <summary>
    /// Repairs values a hand-edited appsettings.json may contain (JSON <c>null</c>, out-of-range ports,
    /// <c>"ServerHost": "192.168.1.10:8888"</c>, an IPv6 / malformed host) so the agent never starts in a state where it
    /// can not connect forever. Returns one human-readable line per fix (logged as WARN by <see cref="Load"/>).
    /// </summary>
    public IReadOnlyList<string> Normalize()
    {
        var problems = new List<string>();
        SecretToken ??= string.Empty;

        if (IsAutoHost(ServerHost))
        {
            ServerHost = AutoHost;
        }
        else if (CommandLineOptions.TryParseServer(ServerHost, out string host, out int? port, out string error))
        {
            if (port != null)
            {
                problems.Add($"ServerHost '{ServerHost}' contains a port: using host '{host}', port {port} (ServerPort ignored)");
                ServerPort = port.Value;
            }

            ServerHost = host;
        }
        else
        {
            problems.Add($"ServerHost: {error} → falling back to \"auto\" (UDP discovery)");
            ServerHost = AutoHost;
        }

        if (ServerPort is < 1 or > 65535)
        {
            problems.Add($"ServerPort {ServerPort} out of range → 8888");
            ServerPort = 8888;
        }

        if (DiscoveryPort is < 1 or > 65535)
        {
            problems.Add($"DiscoveryPort {DiscoveryPort} out of range → 8889");
            DiscoveryPort = 8889;
        }

        if (MulticastPort is < 1 or > 65535)
        {
            problems.Add($"MulticastPort {MulticastPort} out of range → 5005");
            MulticastPort = 5005;
        }

        if (string.IsNullOrWhiteSpace(MulticastGroup))
        {
            MulticastGroup = "239.255.42.99";
        }

        if (RoomId < 0)
        {
            problems.Add($"RoomId {RoomId} is negative → 0 (roomId omitted from the handshake: server uses DEFAULT_ROOM_ID)");
            RoomId = 0;
        }

        return problems;
    }

    /// <summary>Loads the settings; a missing or broken file falls back to the defaults (never crashes the agent).</summary>
    public static AgentSettings Load(string? path = null)
    {
        path ??= Path.Combine(AppContext.BaseDirectory, FileName);
        try
        {
            using FileStream stream = File.OpenRead(path);
            var options = new JsonSerializerOptions
            {
                PropertyNameCaseInsensitive = true,
                ReadCommentHandling = JsonCommentHandling.Skip,
                AllowTrailingCommas = true,
            };
            AgentSettings? settings = JsonSerializer.Deserialize<AgentSettings>(stream, options);
            if (settings == null)
            {
                Log.Warn($"{path} is empty (null JSON): using default settings");
                return new AgentSettings();
            }

            if (string.IsNullOrWhiteSpace(settings.SecretToken))
            {
                Log.Warn($"{path}: SecretToken is empty — the server will reject the handshake (INVALID_TOKEN) " +
                         "and UDP discovery cannot verify any server");
            }

            foreach (string problem in settings.Normalize())
            {
                Log.Warn($"{path}: {problem}");
            }

            return settings;
        }
        catch (Exception ex) when (ex is FileNotFoundException or DirectoryNotFoundException)
        {
            Log.Warn($"{path} not found: using default settings (empty SecretToken → handshake will be rejected)");
            return new AgentSettings();
        }
        catch (Exception ex) when (ex is IOException or UnauthorizedAccessException or JsonException)
        {
            Log.Warn($"{path} unreadable or invalid: using default settings (empty SecretToken → handshake will be rejected)", ex);
            return new AgentSettings();
        }
    }
}
