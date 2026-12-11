using System.Globalization;
using System.Net;
using System.Net.NetworkInformation;
using System.Net.Sockets;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using LabAgent.Logging;

namespace LabAgent.Net;

/// <summary>A LabMaster server found by UDP discovery. <see cref="Address"/> is the reply's SOURCE IP.</summary>
public sealed record DiscoveredServer(IPAddress Address, int TcpPort, int? HttpPort, string? ServerName);

/// <summary>Discovery timings (docs/04 §1a). Defaults: request every 2 s, round gives up after 6 s, back-off 2→4→8→10 s.</summary>
public sealed class DiscoveryOptions
{
    public const int DefaultPort = 8889;

    public int Port { get; init; } = DefaultPort;

    public TimeSpan SendInterval { get; init; } = TimeSpan.FromSeconds(2);

    public TimeSpan RoundTimeout { get; init; } = TimeSpan.FromSeconds(6);

    public TimeSpan InitialBackoff { get; init; } = TimeSpan.FromSeconds(2);

    public TimeSpan MaxBackoff { get; init; } = TimeSpan.FromSeconds(10);

    /// <summary>
    /// Random extra delay in [0, BackoffJitter) added to each back-off, so ~50 agents started together (power-on of a
    /// whole lab) do not keep broadcasting in lock-step.
    /// </summary>
    public TimeSpan BackoffJitter { get; init; } = TimeSpan.FromSeconds(1);

    /// <summary>
    /// Grace time for a BETTER reply after a less-preferred one (see <see cref="DiscoveryProtocol.ReplyRank"/>):
    /// a reply from a virtual host-only adapter (VMware / VirtualBox / Hyper-V – server on this PC answering the
    /// broadcast of that adapter) or from loopback is only used if no reply from a physical NIC's subnet arrives within
    /// this time. Connecting via such an address would make the agent report that IP + the virtual NIC's MAC
    /// (wrong IP in the admin app, Wake-on-LAN to a MAC that does not exist on the wire). A rank-0 reply ends the
    /// round at once, so a normal lab PC (one NIC) is never slowed down.
    /// </summary>
    public TimeSpan LoopbackGrace { get; init; } = TimeSpan.FromMilliseconds(300);
}

/// <summary>An IPv4 subnet of a local, Up NIC; <see cref="IsVirtual"/> = VMware / VirtualBox / Hyper-V / VPN… adapter.</summary>
public readonly record struct LocalSubnet(IPAddress Address, IPAddress Mask, bool IsVirtual);

/// <summary>Valid, proof-verified fields of an <c>LM_SERVER</c> reply.</summary>
public readonly record struct DiscoveryReply(int TcpPort, int? HttpPort, string? ServerName);

/// <summary>
/// Pure functions of the discovery datagram format (docs/01 §8, contract v1.3 §A). No I/O — unit-tested.
/// Request:  <c>{"type":"LM_DISCOVER","v":1,"nonce":"&lt;32 hex&gt;"}</c>.
/// Response: <c>{"type":"LM_SERVER","v":1,"nonce","tcpPort","httpPort","serverName","proof"}</c> where
/// <c>proof = lowercase hex HMAC-SHA256(key = UTF-8 secret, msg = UTF-8 nonce + "|" + tcpPort)</c>.
/// </summary>
public static class DiscoveryProtocol
{
    public const string RequestType = "LM_DISCOVER";
    public const string ResponseType = "LM_SERVER";
    public const int Version = 1;

    /// <summary>The server ignores requests larger than this.</summary>
    public const int MaxRequestBytes = 512;

    /// <summary>Replies larger than this are dropped before parsing (a real reply is ~250 B).</summary>
    public const int MaxResponseBytes = 1024;

    private const int MaxServerNameLength = 64;

    /// <summary>NIC enumeration runs every round (~every 8–16 s): log its failures at most every 10 minutes.</summary>
    private static readonly LogThrottle EnumerationWarnings = new(TimeSpan.FromMinutes(10));

    /// <summary>16 random bytes as 32 lowercase hex chars.</summary>
    public static string NewNonce() => Convert.ToHexString(RandomNumberGenerator.GetBytes(16)).ToLowerInvariant();

    public static bool IsValidNonce(string? nonce)
        => nonce is { Length: 32 } && nonce.All(Uri.IsHexDigit);

    public static byte[] BuildRequest(string nonce)
    {
        if (!IsValidNonce(nonce))
        {
            throw new ArgumentException("nonce must be 32 hex chars", nameof(nonce));
        }

        // Hand-built: three fixed fields, the nonce is validated hex (nothing to escape).
        return Encoding.UTF8.GetBytes($"{{\"type\":\"{RequestType}\",\"v\":{Version},\"nonce\":\"{nonce}\"}}");
    }

    /// <summary>Lowercase hex HMAC-SHA256(key = UTF-8 secret, msg = UTF-8 <c>nonce + "|" + tcpPort</c>).</summary>
    public static string ComputeProof(string secret, string nonce, int tcpPort)
    {
        byte[] mac = ComputeProofBytes(secret, nonce, tcpPort);
        return Convert.ToHexString(mac).ToLowerInvariant();
    }

    private static byte[] ComputeProofBytes(string secret, string nonce, int tcpPort)
        => HMACSHA256.HashData(
            Encoding.UTF8.GetBytes(secret ?? string.Empty),
            Encoding.UTF8.GetBytes(nonce + "|" + tcpPort.ToString(CultureInfo.InvariantCulture)));

    /// <summary>
    /// Parses and verifies a reply. Rejects: oversized, invalid JSON / not an object, wrong type or v,
    /// nonce ≠ <paramref name="expectedNonce"/>, tcpPort outside 1–65535, proof not 64 hex chars or not matching
    /// (constant-time compare — a rogue responder without the secret cannot forge it).
    /// </summary>
    public static bool TryParseResponse(ReadOnlySpan<byte> datagram, string expectedNonce, string secret,
        out DiscoveryReply reply, out string rejectReason)
    {
        reply = default;
        if (datagram.Length == 0 || datagram.Length > MaxResponseBytes)
        {
            rejectReason = $"size {datagram.Length} B";
            return false;
        }

        try
        {
            var reader = new Utf8JsonReader(datagram);
            using JsonDocument doc = JsonDocument.ParseValue(ref reader);
            JsonElement root = doc.RootElement;
            if (root.ValueKind != JsonValueKind.Object)
            {
                rejectReason = "not a JSON object";
                return false;
            }

            if (!TryGetString(root, "type", out string? type) || type != ResponseType)
            {
                rejectReason = "wrong type";
                return false;
            }

            if (!TryGetInt(root, "v", out int v) || v != Version)
            {
                rejectReason = "wrong version";
                return false;
            }

            if (!TryGetString(root, "nonce", out string? nonce) || !string.Equals(nonce, expectedNonce, StringComparison.Ordinal))
            {
                rejectReason = "nonce mismatch";
                return false;
            }

            if (!TryGetInt(root, "tcpPort", out int tcpPort) || tcpPort is < 1 or > 65535)
            {
                rejectReason = "invalid tcpPort";
                return false;
            }

            if (!TryGetString(root, "proof", out string? proof) || proof!.Length != 64 || !proof.All(Uri.IsHexDigit))
            {
                rejectReason = "invalid proof format";
                return false;
            }

            byte[] expected = ComputeProofBytes(secret, expectedNonce, tcpPort);
            if (!CryptographicOperations.FixedTimeEquals(Convert.FromHexString(proof), expected))
            {
                rejectReason = "proof mismatch (different secret / rogue server)";
                return false;
            }

            int? httpPort = TryGetInt(root, "httpPort", out int hp) && hp is >= 1 and <= 65535 ? hp : null;
            string? name = TryGetString(root, "serverName", out string? n) ? Sanitize(n) : null;
            reply = new DiscoveryReply(tcpPort, httpPort, name);
            rejectReason = string.Empty;
            return true;
        }
        catch (JsonException)
        {
            rejectReason = "invalid JSON";
            return false;
        }
    }

    /// <summary>Directed broadcast <c>ip | ~mask</c>; null for non-IPv4 input or /31, /32 masks.</summary>
    public static IPAddress? DirectedBroadcast(IPAddress ip, IPAddress mask)
    {
        if (ip.AddressFamily != AddressFamily.InterNetwork || mask.AddressFamily != AddressFamily.InterNetwork)
        {
            return null;
        }

        byte[] a = ip.GetAddressBytes();
        byte[] m = mask.GetAddressBytes();
        uint maskBits = (uint)(m[0] << 24 | m[1] << 16 | m[2] << 8 | m[3]);
        if (maskBits is 0xFFFFFFFF or 0xFFFFFFFE)
        {
            return null; // /32 or /31: no broadcast address
        }

        var b = new byte[4];
        for (int i = 0; i < 4; i++)
        {
            b[i] = (byte)(a[i] | ~m[i]);
        }

        return new IPAddress(b);
    }

    /// <summary>
    /// Request destinations: limited broadcast, loopback (server on the same PC), then each NIC's directed broadcast
    /// (Windows sends 255.255.255.255 out of one interface only). Distinct, order kept.
    /// </summary>
    public static IReadOnlyList<IPEndPoint> BuildTargets(IEnumerable<(IPAddress Address, IPAddress Mask)> interfaces, int port)
    {
        var list = new List<IPAddress> { IPAddress.Broadcast, IPAddress.Loopback };
        foreach ((IPAddress address, IPAddress mask) in interfaces)
        {
            if (IPAddress.IsLoopback(address))
            {
                continue;
            }

            IPAddress? bc = DirectedBroadcast(address, mask);
            if (bc != null && !list.Contains(bc))
            {
                list.Add(bc);
            }
        }

        return list.Select(a => new IPEndPoint(a, port)).ToList();
    }

    /// <summary>
    /// Preference of a verified reply from <paramref name="host"/> (lower = better):
    /// 0 = on the subnet of a physical NIC, or not on any local subnet (a routed / remote server);
    /// 1 = only on the subnet of a virtual adapter (VMware VMnet, VirtualBox host-only, Hyper-V, VPN…);
    /// 2 = loopback (server on this PC answering 127.0.0.1).
    /// Pure – O(number of local subnets).
    /// </summary>
    public static int ReplyRank(IPAddress host, IReadOnlyList<LocalSubnet> subnets)
    {
        if (IPAddress.IsLoopback(host))
        {
            return 2;
        }

        bool onVirtual = false;
        foreach (LocalSubnet sn in subnets)
        {
            if (SameSubnet(host, sn.Address, sn.Mask))
            {
                if (!sn.IsVirtual)
                {
                    return 0;
                }

                onVirtual = true;
            }
        }

        return onVirtual ? 1 : 0;
    }

    /// <summary>(a AND mask) == (b AND mask) for IPv4; false for other families / malformed masks.</summary>
    public static bool SameSubnet(IPAddress a, IPAddress b, IPAddress mask)
    {
        if (a.AddressFamily != AddressFamily.InterNetwork || b.AddressFamily != AddressFamily.InterNetwork
            || mask.AddressFamily != AddressFamily.InterNetwork)
        {
            return false;
        }

        byte[] x = a.GetAddressBytes(), y = b.GetAddressBytes(), m = mask.GetAddressBytes();
        for (int i = 0; i < 4; i++)
        {
            if ((x[i] & m[i]) != (y[i] & m[i]))
            {
                return false;
            }
        }

        return true;
    }

    /// <summary>IPv4 address/mask pairs of every Up, non-loopback, non-tunnel interface (errors → empty).</summary>
    public static IEnumerable<(IPAddress Address, IPAddress Mask)> LocalIPv4Interfaces() =>
        LocalSubnets().Select(s => (s.Address, s.Mask));

    /// <summary>Like <see cref="LocalIPv4Interfaces"/> plus whether each NIC is virtual (<see cref="MacAddressResolver.IsVirtual"/>).</summary>
    public static IReadOnlyList<LocalSubnet> LocalSubnets()
    {
        var result = new List<LocalSubnet>();
        NetworkInterface[] nics;
        try
        {
            nics = NetworkInterface.GetAllNetworkInterfaces();
        }
        catch (Exception ex) when (ex is NetworkInformationException or SocketException or InvalidOperationException)
        {
            if (EnumerationWarnings.ShouldLog("enum"))
            {
                Log.Warn("Discovery: cannot enumerate network interfaces (using broadcast + loopback only)", ex);
            }

            return result;
        }

        foreach (NetworkInterface nic in nics)
        {
            try
            {
                if (nic.OperationalStatus != OperationalStatus.Up
                    || nic.NetworkInterfaceType is NetworkInterfaceType.Loopback or NetworkInterfaceType.Tunnel)
                {
                    continue;
                }

                bool isVirtual = MacAddressResolver.IsVirtual(nic.Description, nic.Name);
                foreach (UnicastIPAddressInformation u in nic.GetIPProperties().UnicastAddresses)
                {
                    if (u.Address.AddressFamily == AddressFamily.InterNetwork && u.IPv4Mask is { } mask
                        && !mask.Equals(IPAddress.Any))
                    {
                        result.Add(new LocalSubnet(u.Address, mask, isVirtual));
                    }
                }
            }
            catch (Exception ex) when (ex is NetworkInformationException or SocketException or InvalidOperationException
                                           or NotSupportedException or PlatformNotSupportedException)
            {
                // One odd adapter (VPN / driver being removed) must not hide the other NICs.
                if (EnumerationWarnings.ShouldLog("nic:" + nic.Id))
                {
                    Log.Warn($"Discovery: skipping network interface '{nic.Name}'", ex);
                }
            }
        }

        return result;
    }

    private static bool TryGetString(JsonElement root, string name, out string? value)
    {
        value = null;
        if (root.TryGetProperty(name, out JsonElement e) && e.ValueKind == JsonValueKind.String)
        {
            value = e.GetString();
            return value != null;
        }

        return false;
    }

    private static bool TryGetInt(JsonElement root, string name, out int value)
    {
        value = 0;
        return root.TryGetProperty(name, out JsonElement e) && e.ValueKind == JsonValueKind.Number && e.TryGetInt32(out value);
    }

    private static string Sanitize(string? s)
    {
        if (string.IsNullOrEmpty(s))
        {
            return string.Empty;
        }

        string clean = new(s.Where(c => !char.IsControl(c)).Take(MaxServerNameLength).ToArray());
        return clean;
    }
}

/// <summary>UDP send/receive used by <see cref="ServerDiscovery"/> (injectable for tests).</summary>
public interface IDiscoveryTransport : IDisposable
{
    Task SendAsync(byte[] datagram, IPEndPoint target, CancellationToken ct);

    Task<(byte[] Data, IPEndPoint Remote)> ReceiveAsync(CancellationToken ct);
}

/// <summary>Real transport: an ephemeral-port UDP socket with broadcast enabled.</summary>
public sealed class UdpDiscoveryTransport : IDiscoveryTransport
{
    private const int SioUdpConnReset = -1744830452; // 0x9800000C

    private readonly UdpClient _udp;

    public UdpDiscoveryTransport(IPAddress? bindAddress = null)
    {
        _udp = new UdpClient(new IPEndPoint(bindAddress ?? IPAddress.Any, 0));
        try
        {
            _udp.EnableBroadcast = true;
        }
        catch
        {
            _udp.Dispose(); // never leak the socket when the constructor fails
            throw;
        }

        try
        {
            // Windows: an ICMP "port unreachable" (e.g. nothing on 127.0.0.1:8889) would otherwise surface as
            // SocketException(ConnectionReset) on the NEXT receive and abort the round.
            _udp.Client.IOControl(SioUdpConnReset, new byte[] { 0, 0, 0, 0 }, null);
        }
        catch (Exception ex) when (ex is SocketException or PlatformNotSupportedException or NotSupportedException)
        {
            // best effort; ReceiveAsync callers also skip ConnectionReset
        }
    }

    public async Task SendAsync(byte[] datagram, IPEndPoint target, CancellationToken ct)
        => await _udp.SendAsync(datagram, target, ct).ConfigureAwait(false);

    public async Task<(byte[] Data, IPEndPoint Remote)> ReceiveAsync(CancellationToken ct)
    {
        UdpReceiveResult r = await _udp.ReceiveAsync(ct).ConfigureAwait(false);
        return (r.Buffer, r.RemoteEndPoint);
    }

    public void Dispose() => _udp.Dispose();
}

/// <summary>
/// Finds the Central Server on the LAN (docs/04 §1a). A round sends <c>LM_DISCOVER</c> every
/// <see cref="DiscoveryOptions.SendInterval"/> to all targets with a fresh nonce and accepts the BEST reply whose proof
/// verifies: a rank-0 reply (<see cref="DiscoveryProtocol.ReplyRank"/>: physical NIC subnet / remote) is taken at once;
/// a rank-1 (virtual adapter) or rank-2 (loopback) reply opens a <see cref="DiscoveryOptions.LoopbackGrace"/> window
/// in which a better one may still win;
/// it gives up after <see cref="DiscoveryOptions.RoundTimeout"/>. <see cref="DiscoverAsync"/> repeats rounds forever
/// with back-off + jitter. Runs on the ThreadPool only — it never touches the UI thread or the watchdog.
/// Repetitive log lines (ignored replies, socket errors) are rate-limited: rounds repeat forever.
/// </summary>
public sealed class ServerDiscovery
{
    private static readonly TimeSpan RepeatLogInterval = TimeSpan.FromMinutes(5);

    private readonly string _secret;
    private readonly DiscoveryOptions _options;
    private readonly Func<IDiscoveryTransport> _transportFactory;
    private readonly Func<IReadOnlyList<IPEndPoint>> _targets;
    private readonly Func<IReadOnlyList<LocalSubnet>> _subnets;
    private readonly LogThrottle _logThrottle = new(RepeatLogInterval);

    public ServerDiscovery(string secret, DiscoveryOptions? options = null,
        Func<IDiscoveryTransport>? transportFactory = null, Func<IReadOnlyList<IPEndPoint>>? targets = null,
        Func<IReadOnlyList<LocalSubnet>>? subnets = null)
    {
        _secret = secret ?? string.Empty;
        _options = options ?? new DiscoveryOptions();
        _transportFactory = transportFactory ?? (static () => new UdpDiscoveryTransport());
        int port = _options.Port;
        _targets = targets ?? (() => DiscoveryProtocol.BuildTargets(DiscoveryProtocol.LocalIPv4Interfaces(), port));
        _subnets = subnets ?? DiscoveryProtocol.LocalSubnets;
    }

    public DiscoveryOptions Options => _options;

    /// <summary>Valid replies whose proof did NOT verify (different secret / rogue responder). Diagnostics / tests.</summary>
    public int ProofMismatchCount => Volatile.Read(ref _proofMismatches);

    private int _proofMismatches;

    /// <summary>Delay before the round after <paramref name="failedRounds"/> consecutive failed rounds (≥ 1): 2, 4, 8, 10, 10... s.</summary>
    public static TimeSpan BackoffAfter(int failedRounds, DiscoveryOptions options)
    {
        int exp = Math.Clamp(failedRounds - 1, 0, 16);
        double ms = options.InitialBackoff.TotalMilliseconds * Math.Pow(2, exp);
        return TimeSpan.FromMilliseconds(Math.Min(ms, options.MaxBackoff.TotalMilliseconds));
    }

    /// <summary><see cref="BackoffAfter"/> plus uniform jitter in [0, <see cref="DiscoveryOptions.BackoffJitter"/>).</summary>
    public static TimeSpan BackoffWithJitter(int failedRounds, DiscoveryOptions options, Random rng)
    {
        int jitterMs = (int)Math.Clamp(options.BackoffJitter.TotalMilliseconds, 0, int.MaxValue);
        return BackoffAfter(failedRounds, options) + TimeSpan.FromMilliseconds(jitterMs > 0 ? rng.Next(jitterMs) : 0);
    }

    /// <summary>Repeats rounds until a server answers (or <paramref name="ct"/> is cancelled).</summary>
    public async Task<DiscoveredServer> DiscoverAsync(CancellationToken ct)
    {
        int failed = 0;
        while (true)
        {
            ct.ThrowIfCancellationRequested();
            DiscoveredServer? found = await RunRoundAsync(ct).ConfigureAwait(false);
            if (found != null)
            {
                return found;
            }

            failed++;
            TimeSpan wait = BackoffWithJitter(failed, _options, Random.Shared);
            if (failed == 1 || failed % 10 == 0)
            {
                Log.Info($"Discovery: no LabMaster server answered on UDP {_options.Port} (round {failed}); retry in {wait.TotalSeconds:0}s");
            }

            await Task.Delay(wait, ct).ConfigureAwait(false);
        }
    }

    /// <summary>One round; null when nobody answered with a valid proof in time.</summary>
    public async Task<DiscoveredServer?> RunRoundAsync(CancellationToken ct)
    {
        string nonce = DiscoveryProtocol.NewNonce();
        byte[] request = DiscoveryProtocol.BuildRequest(nonce);

        IDiscoveryTransport transport;
        try
        {
            transport = _transportFactory();
        }
        catch (Exception ex) when (ex is SocketException or ObjectDisposedException or InvalidOperationException
                                       or NotSupportedException or PlatformNotSupportedException)
        {
            // e.g. IPv4 disabled / no network stack: retried every round, so log rarely.
            if (_logThrottle.ShouldLog("socket"))
            {
                Log.Warn("Discovery: cannot open UDP socket (will keep retrying)", ex);
            }

            return null;
        }

        IReadOnlyList<LocalSubnet> subnets;
        try
        {
            subnets = _subnets();
        }
        catch (Exception)
        {
            subnets = Array.Empty<LocalSubnet>(); // every non-loopback reply then ranks 0 (old behaviour)
        }

        DiscoveredServer? best = null;
        int bestRank = int.MaxValue;
        using (transport)
        using (var roundCts = CancellationTokenSource.CreateLinkedTokenSource(ct))
        using (var receiveCts = CancellationTokenSource.CreateLinkedTokenSource(roundCts.Token))
        {
            roundCts.CancelAfter(_options.RoundTimeout);
            Task sender = SendLoopAsync(transport, request, roundCts.Token);
            try
            {
                while (true)
                {
                    (byte[] Data, IPEndPoint Remote) datagram;
                    try
                    {
                        datagram = await transport.ReceiveAsync(receiveCts.Token).ConfigureAwait(false);
                    }
                    catch (SocketException ex) when (ex.SocketErrorCode is SocketError.ConnectionReset or SocketError.MessageSize)
                    {
                        continue; // ICMP unreachable echo / oversized datagram: keep listening
                    }

                    IPAddress host = datagram.Remote.Address.IsIPv4MappedToIPv6
                        ? datagram.Remote.Address.MapToIPv4()
                        : datagram.Remote.Address;
                    if (!DiscoveryProtocol.TryParseResponse(datagram.Data, nonce, _secret, out DiscoveryReply reply, out string reason))
                    {
                        LogRejected(host, reason);
                        continue;
                    }

                    var server = new DiscoveredServer(host, reply.TcpPort, reply.HttpPort, reply.ServerName);
                    int rank = DiscoveryProtocol.ReplyRank(host, subnets);
                    if (rank == 0 || _options.LoopbackGrace <= TimeSpan.Zero)
                    {
                        return Found(server);
                    }

                    // Virtual-adapter / loopback reply: keep the best so far, give a better one a short grace window
                    // (opened once, by the first such reply).
                    if (rank < bestRank)
                    {
                        if (best == null)
                        {
                            receiveCts.CancelAfter(_options.LoopbackGrace);
                        }

                        best = server;
                        bestRank = rank;
                    }
                }
            }
            catch (OperationCanceledException) when (!ct.IsCancellationRequested)
            {
                // round timeout or grace elapsed
                return best == null ? null : Found(best);
            }
            catch (Exception ex) when (ex is SocketException or ObjectDisposedException)
            {
                if (_logThrottle.ShouldLog("receive"))
                {
                    Log.Warn("Discovery: UDP receive failed", ex);
                }

                return best == null ? null : Found(best);
            }
            finally
            {
                roundCts.Cancel();
                try
                {
                    await sender.ConfigureAwait(false);
                }
                catch (Exception)
                {
                    // sender ends with OperationCanceledException
                }
            }
        }
    }

    private DiscoveredServer Found(DiscoveredServer server)
    {
        // Rediscovery of the same server (e.g. its TCP port is firewalled) repeats every ~25 s: log it once in a while.
        if (_logThrottle.ShouldLog($"found:{server.Address}:{server.TcpPort}"))
        {
            Log.Info($"Discovery: server '{server.ServerName}' at {server.Address}:{server.TcpPort} (proof OK)");
        }

        return server;
    }

    private void LogRejected(IPAddress from, string reason)
    {
        if (reason.StartsWith("proof mismatch", StringComparison.Ordinal))
        {
            Interlocked.Increment(ref _proofMismatches);

            // Most likely a LabMaster server configured with another AGENT_HANDSHAKE_SECRET (or a rogue responder):
            // worth a WARN, otherwise the tray just says "searching" forever with no hint. Never logs the secret/proof.
            if (_logThrottle.ShouldLog("mismatch:" + from))
            {
                Log.Warn($"Discovery: ignored reply from {from}: proof does not match our SecretToken " +
                         "(server uses a different secret, or a rogue responder)");
            }

            return;
        }

        if (_logThrottle.ShouldLog("reject:" + from))
        {
            Log.Debug($"Discovery: ignored datagram from {from}: {reason}");
        }
    }

    private async Task SendLoopAsync(IDiscoveryTransport transport, byte[] request, CancellationToken ct)
    {
        IReadOnlyList<IPEndPoint> targets;
        try
        {
            targets = _targets();
        }
        catch (Exception ex)
        {
            if (_logThrottle.ShouldLog("targets"))
            {
                Log.Warn("Discovery: cannot build target list; using broadcast + loopback", ex);
            }

            targets = DiscoveryProtocol.BuildTargets(Array.Empty<(IPAddress, IPAddress)>(), _options.Port);
        }

        while (!ct.IsCancellationRequested)
        {
            foreach (IPEndPoint target in targets)
            {
                try
                {
                    await transport.SendAsync(request, target, ct).ConfigureAwait(false);
                }
                catch (Exception ex) when (ex is SocketException or ObjectDisposedException)
                {
                    // unreachable network / NIC just went down: try the other targets
                }
            }

            await Task.Delay(_options.SendInterval, ct).ConfigureAwait(false);
        }
    }
}
