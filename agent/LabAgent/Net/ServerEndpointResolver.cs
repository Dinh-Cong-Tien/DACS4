using LabAgent.Config;
using LabAgent.Logging;

namespace LabAgent.Net;

/// <summary>Where the next TCP connect goes.</summary>
public readonly record struct ServerEndpoint(string Host, int Port, bool Discovered)
{
    public override string ToString() => Host.Contains(':') ? $"[{Host}]:{Port}" : $"{Host}:{Port}";
}

/// <summary>
/// Chooses the server endpoint for each connect attempt (docs/04 §1a). Explicit <c>ServerHost</c> → always that host.
/// <c>"auto"</c> / empty → UDP discovery; the discovered host is cached (memory only) and re-used on reconnect; after
/// <see cref="FailuresBeforeRediscover"/> consecutive failed connects the cache is dropped and discovery runs again.
/// Used only by the single reconnect loop (not thread-safe by design).
/// </summary>
public sealed class ServerEndpointResolver
{
    public const int FailuresBeforeRediscover = 3;

    private readonly ServerEndpoint? _explicit;
    private readonly Func<CancellationToken, Task<DiscoveredServer>>? _discover;
    private ServerEndpoint? _cached;
    private int _failures;

    private ServerEndpointResolver(ServerEndpoint? explicitEndpoint, Func<CancellationToken, Task<DiscoveredServer>>? discover)
    {
        _explicit = explicitEndpoint;
        _discover = discover;
    }

    public static ServerEndpointResolver Fixed(string host, int port) => new(new ServerEndpoint(host, port, false), null);

    public static ServerEndpointResolver Auto(Func<CancellationToken, Task<DiscoveredServer>> discover)
        => new(null, discover ?? throw new ArgumentNullException(nameof(discover)));

    /// <summary>Production wiring from <see cref="AgentSettings"/>.</summary>
    public static ServerEndpointResolver FromSettings(AgentSettings settings)
    {
        if (!AgentSettings.IsAutoHost(settings.ServerHost))
        {
            return Fixed(settings.ServerHost.Trim(), settings.ServerPort);
        }

        var discovery = new ServerDiscovery(settings.SecretToken, new DiscoveryOptions { Port = settings.DiscoveryPort });
        return Auto(discovery.DiscoverAsync);
    }

    public bool IsAutoDiscovery => _explicit == null;

    /// <summary>Currently cached discovered endpoint (null = next resolve runs discovery).</summary>
    public ServerEndpoint? Cached => _cached;

    /// <summary>Consecutive failed connects to the cached host.</summary>
    public int ConsecutiveFailures => _failures;

    /// <summary>Raised (on the caller's thread) right before a discovery starts.</summary>
    public event Action? Discovering;

    /// <summary>Endpoint for the next attempt; in auto mode without a cache this waits (forever) for discovery.</summary>
    public async Task<ServerEndpoint> ResolveAsync(CancellationToken ct)
    {
        if (_explicit is { } fixedEndpoint)
        {
            return fixedEndpoint;
        }

        if (_cached is { } cached)
        {
            return cached;
        }

        Discovering?.Invoke();
        DiscoveredServer server = await _discover!(ct).ConfigureAwait(false);
        var endpoint = new ServerEndpoint(server.Address.ToString(), server.TcpPort, true);
        _cached = endpoint;
        _failures = 0;
        return endpoint;
    }

    /// <summary>The endpoint answered with a HANDSHAKE_RESP (accepted or not): it is a live LabMaster server.</summary>
    public void ReportReachable() => _failures = 0;

    /// <summary>Connect/handshake failed before any HANDSHAKE_RESP.</summary>
    public void ReportConnectFailed()
    {
        if (_explicit != null || _cached == null)
        {
            return;
        }

        _failures++;
        if (_failures >= FailuresBeforeRediscover)
        {
            Log.Info($"{_failures} failed connects to cached server {_cached}: rediscovering");
            _cached = null;
            _failures = 0;
        }
    }
}
