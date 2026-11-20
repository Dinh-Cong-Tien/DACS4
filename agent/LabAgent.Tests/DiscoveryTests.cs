using System.Net;
using System.Net.Sockets;
using System.Text;
using System.Text.Json;
using LabAgent.Config;
using LabAgent.Net;

namespace LabAgent.Tests;

public class DiscoveryProtocolTests
{
    private const string Secret = "VKU_DACS4_LABMASTER_SECRET_2026";
    private const string Nonce = "00112233445566778899aabbccddeeff";

    // Reference values computed independently with Python: hmac.new(key, msg, hashlib.sha256).hexdigest()
    private const string ProofVector = "2cdd94ff0100656182b9f9eb60e25eac1bcf0601d2c08f128a45d71d9cb4b745";

    private static byte[] Reply(string nonce = Nonce, int tcpPort = 8888, string? proof = null, string type = "LM_SERVER", int v = 1)
    {
        proof ??= DiscoveryProtocol.ComputeProof(Secret, nonce, tcpPort);
        return JsonSerializer.SerializeToUtf8Bytes(new Dictionary<string, object>
        {
            ["type"] = type, ["v"] = v, ["nonce"] = nonce, ["tcpPort"] = tcpPort, ["httpPort"] = 8080,
            ["serverName"] = "LAB-SERVER", ["proof"] = proof,
        });
    }

    [Fact]
    public void Proof_MatchesReferenceVector()
    {
        Assert.Equal(ProofVector, DiscoveryProtocol.ComputeProof(Secret, Nonce, 8888));
        Assert.Equal("d17a3e1a8ed3acb293b977a0276a06451f5d93ad88310d820ba8e2b50b8408c3",
            DiscoveryProtocol.ComputeProof("secret", "0123456789abcdef0123456789abcdef", 9000));
    }

    [Fact]
    public void Request_IsSmallJsonWithFreshHexNonce()
    {
        string n1 = DiscoveryProtocol.NewNonce();
        string n2 = DiscoveryProtocol.NewNonce();
        Assert.True(DiscoveryProtocol.IsValidNonce(n1));
        Assert.Equal(n1.ToLowerInvariant(), n1);
        Assert.NotEqual(n1, n2);

        byte[] req = DiscoveryProtocol.BuildRequest(n1);
        Assert.True(req.Length <= DiscoveryProtocol.MaxRequestBytes);
        using JsonDocument doc = JsonDocument.Parse(req);
        Assert.Equal("LM_DISCOVER", doc.RootElement.GetProperty("type").GetString());
        Assert.Equal(1, doc.RootElement.GetProperty("v").GetInt32());
        Assert.Equal(n1, doc.RootElement.GetProperty("nonce").GetString());
        Assert.Throws<ArgumentException>(() => DiscoveryProtocol.BuildRequest("xyz"));
    }

    [Fact]
    public void ValidReply_IsAccepted()
    {
        Assert.True(DiscoveryProtocol.TryParseResponse(Reply(proof: ProofVector), Nonce, Secret, out DiscoveryReply r, out _));
        Assert.Equal(8888, r.TcpPort);
        Assert.Equal(8080, r.HttpPort);
        Assert.Equal("LAB-SERVER", r.ServerName);
    }

    [Fact]
    public void UppercaseHexProof_IsAccepted()
        => Assert.True(DiscoveryProtocol.TryParseResponse(Reply(proof: ProofVector.ToUpperInvariant()), Nonce, Secret, out _, out _));

    [Fact]
    public void WrongProof_IsRejected()
    {
        string wrong = DiscoveryProtocol.ComputeProof("other-secret", Nonce, 8888);
        Assert.False(DiscoveryProtocol.TryParseResponse(Reply(proof: wrong), Nonce, Secret, out _, out string reason));
        Assert.Contains("proof", reason);
        // Proof for another port (attacker re-pointing the agent to a different port) is rejected too.
        Assert.False(DiscoveryProtocol.TryParseResponse(Reply(tcpPort: 9999, proof: ProofVector), Nonce, Secret, out _, out _));
        Assert.False(DiscoveryProtocol.TryParseResponse(Reply(proof: "abc"), Nonce, Secret, out _, out _));
        Assert.False(DiscoveryProtocol.TryParseResponse(Reply(proof: new string('z', 64)), Nonce, Secret, out _, out _));
    }

    [Fact]
    public void WrongNonce_IsRejected_EvenWithMatchingProof()
    {
        const string other = "ffeeddccbbaa99887766554433221100";
        byte[] replay = Reply(nonce: other); // valid proof for the OTHER nonce (replayed old reply)
        Assert.False(DiscoveryProtocol.TryParseResponse(replay, Nonce, Secret, out _, out string reason));
        Assert.Equal("nonce mismatch", reason);
    }

    [Theory]
    [InlineData("not json")]
    [InlineData("[1,2,3]")]
    [InlineData("{\"type\":\"LM_SERVER\"")]
    [InlineData("{\"type\":\"LM_SERVER\",\"v\":1,\"nonce\":\"00112233445566778899aabbccddeeff\",\"tcpPort\":\"8888\",\"proof\":\"x\"}")]
    [InlineData("{\"type\":\"LM_SERVER\",\"v\":1,\"nonce\":\"00112233445566778899aabbccddeeff\",\"tcpPort\":0,\"proof\":\"x\"}")]
    [InlineData("")]
    public void MalformedReply_IsRejected(string json)
        => Assert.False(DiscoveryProtocol.TryParseResponse(Encoding.UTF8.GetBytes(json), Nonce, Secret, out _, out _));

    [Fact]
    public void WrongTypeOrVersion_IsRejected()
    {
        Assert.False(DiscoveryProtocol.TryParseResponse(Reply(type: "LM_DISCOVER"), Nonce, Secret, out _, out _));
        Assert.False(DiscoveryProtocol.TryParseResponse(Reply(v: 2), Nonce, Secret, out _, out _));
    }

    [Fact]
    public void OversizedReply_IsRejected()
    {
        var big = new byte[DiscoveryProtocol.MaxResponseBytes + 1];
        Array.Fill(big, (byte)' ');
        byte[] valid = Reply();
        Array.Copy(valid, big, valid.Length); // valid JSON + trailing whitespace, but too large
        Assert.False(DiscoveryProtocol.TryParseResponse(big, Nonce, Secret, out _, out string reason));
        Assert.StartsWith("size", reason);
    }

    [Theory]
    [InlineData("192.168.1.23", "255.255.255.0", "192.168.1.255")]
    [InlineData("10.10.5.7", "255.255.0.0", "10.10.255.255")]
    [InlineData("172.16.3.130", "255.255.255.128", "172.16.3.255")]
    [InlineData("10.0.0.1", "255.255.255.255", null)]
    [InlineData("10.0.0.1", "255.255.255.254", null)]
    public void DirectedBroadcast_IsComputed(string ip, string mask, string? expected)
    {
        IPAddress? bc = DiscoveryProtocol.DirectedBroadcast(IPAddress.Parse(ip), IPAddress.Parse(mask));
        Assert.Equal(expected, bc?.ToString());
    }

    [Fact]
    public void Targets_IncludeBroadcastLoopbackAndEachNicOnce()
    {
        var nics = new[]
        {
            (IPAddress.Parse("192.168.1.23"), IPAddress.Parse("255.255.255.0")),
            (IPAddress.Parse("192.168.1.24"), IPAddress.Parse("255.255.255.0")), // same subnet → deduplicated
            (IPAddress.Parse("10.0.0.5"), IPAddress.Parse("255.0.0.0")),
            (IPAddress.Loopback, IPAddress.Parse("255.0.0.0")),
        };
        var targets = DiscoveryProtocol.BuildTargets(nics, 8889).Select(t => t.ToString()).ToList();
        Assert.Equal(new[] { "255.255.255.255:8889", "127.0.0.1:8889", "192.168.1.255:8889", "10.255.255.255:8889" }, targets);
    }

    [Fact]
    public void Backoff_GrowsToTenSeconds()
    {
        var o = new DiscoveryOptions();
        Assert.Equal(new[] { 2.0, 4.0, 8.0, 10.0, 10.0 },
            Enumerable.Range(1, 5).Select(n => ServerDiscovery.BackoffAfter(n, o).TotalSeconds).ToArray());
        Assert.Equal(TimeSpan.FromSeconds(2), o.SendInterval);
        Assert.Equal(TimeSpan.FromSeconds(6), o.RoundTimeout);
        Assert.Equal(8889, o.Port);
    }
}

/// <summary>Fake transport: records sends, answers each request via a callback (nonce → replies).</summary>
internal sealed class FakeTransport : IDiscoveryTransport
{
    private readonly System.Threading.Channels.Channel<(byte[], IPEndPoint)> _inbox =
        System.Threading.Channels.Channel.CreateUnbounded<(byte[], IPEndPoint)>();

    private readonly Func<string, IPEndPoint, IEnumerable<(byte[] Data, IPEndPoint From)>> _respond;

    public FakeTransport(Func<string, IPEndPoint, IEnumerable<(byte[] Data, IPEndPoint From)>> respond) => _respond = respond;

    public List<IPEndPoint> Sent { get; } = new();

    public Task SendAsync(byte[] datagram, IPEndPoint target, CancellationToken ct)
    {
        lock (Sent)
        {
            Sent.Add(target);
        }

        using JsonDocument doc = JsonDocument.Parse(datagram);
        string nonce = doc.RootElement.GetProperty("nonce").GetString()!;
        foreach ((byte[] data, IPEndPoint from) in _respond(nonce, target))
        {
            _inbox.Writer.TryWrite((data, from));
        }

        return Task.CompletedTask;
    }

    public async Task<(byte[] Data, IPEndPoint Remote)> ReceiveAsync(CancellationToken ct)
        => await _inbox.Reader.ReadAsync(ct);

    public void Dispose()
    {
    }
}

public class ServerDiscoveryTests
{
    private const string Secret = "s3cret";

    private static readonly DiscoveryOptions Fast = new()
    {
        SendInterval = TimeSpan.FromMilliseconds(50),
        RoundTimeout = TimeSpan.FromMilliseconds(400),
        InitialBackoff = TimeSpan.FromMilliseconds(10),
        MaxBackoff = TimeSpan.FromMilliseconds(20),
    };

    private static readonly IPEndPoint Target = new(IPAddress.Parse("192.168.1.255"), 8889);

    private static byte[] Reply(string nonce, string secret, int port = 8888, string? nonceInBody = null)
        => JsonSerializer.SerializeToUtf8Bytes(new Dictionary<string, object>
        {
            ["type"] = "LM_SERVER", ["v"] = 1, ["nonce"] = nonceInBody ?? nonce, ["tcpPort"] = port, ["httpPort"] = 8080,
            ["serverName"] = "srv", ["proof"] = DiscoveryProtocol.ComputeProof(secret, nonce, port),
        });

    [Fact]
    public async Task Host_IsTheDatagramSourceIp()
    {
        var from = new IPEndPoint(IPAddress.Parse("192.168.1.10"), 8889);
        var transport = new FakeTransport((nonce, _) => new[] { (Reply(nonce, Secret, 9100), from) });
        var discovery = new ServerDiscovery(Secret, Fast, () => transport, () => new[] { Target });

        DiscoveredServer? found = await discovery.RunRoundAsync(CancellationToken.None);

        Assert.NotNull(found);
        Assert.Equal(IPAddress.Parse("192.168.1.10"), found!.Address);
        Assert.Equal(9100, found.TcpPort);
        Assert.Equal(8080, found.HttpPort);
        Assert.Contains(Target, transport.Sent);
    }

    [Fact]
    public async Task RogueReplyIsIgnored_RealServerStillFound()
    {
        var rogue = new IPEndPoint(IPAddress.Parse("192.168.1.66"), 8889);
        var real = new IPEndPoint(IPAddress.Parse("192.168.1.10"), 8889);
        var transport = new FakeTransport((nonce, _) => new[]
        {
            (Reply(nonce, "wrong-secret"), rogue),
            (Encoding.UTF8.GetBytes("garbage"), rogue),
            (Reply(nonce, Secret), real),
        });
        var discovery = new ServerDiscovery(Secret, Fast, () => transport, () => new[] { Target });

        DiscoveredServer? found = await discovery.RunRoundAsync(CancellationToken.None);
        Assert.Equal(real.Address, found?.Address);
    }

    [Fact]
    public async Task RoundTimesOut_WhenOnlyRogueAnswers_AndResendsEveryInterval()
    {
        var rogue = new IPEndPoint(IPAddress.Parse("192.168.1.66"), 8889);
        var transport = new FakeTransport((nonce, _) => new[] { (Reply(nonce, "wrong-secret"), rogue) });
        var discovery = new ServerDiscovery(Secret, Fast, () => transport, () => new[] { Target });

        var sw = System.Diagnostics.Stopwatch.StartNew();
        DiscoveredServer? found = await discovery.RunRoundAsync(CancellationToken.None);

        Assert.Null(found);
        Assert.InRange(sw.ElapsedMilliseconds, 350, 5000);
        Assert.True(transport.Sent.Count >= 3, $"sent {transport.Sent.Count}"); // 400 ms round / 50 ms interval
    }

    [Fact]
    public async Task DiscoverAsync_RetriesRoundsUntilFound_AndHonoursCancellation()
    {
        int requests = 0;
        var from = new IPEndPoint(IPAddress.Parse("10.0.0.2"), 8889);
        var discovery = new ServerDiscovery(Secret, Fast,
            () => new FakeTransport((nonce, _) =>
                Interlocked.Increment(ref requests) > 12 ? new[] { (Reply(nonce, Secret), from) } : Array.Empty<(byte[], IPEndPoint)>()),
            () => new[] { Target });

        DiscoveredServer found = await discovery.DiscoverAsync(new CancellationTokenSource(TimeSpan.FromSeconds(20)).Token);
        Assert.Equal(from.Address, found.Address);

        var silent = new ServerDiscovery(Secret, Fast, () => new FakeTransport((_, _) => Array.Empty<(byte[], IPEndPoint)>()), () => new[] { Target });
        using var cts = new CancellationTokenSource(TimeSpan.FromMilliseconds(300));
        await Assert.ThrowsAnyAsync<OperationCanceledException>(() => silent.DiscoverAsync(cts.Token));
    }

    [Fact]
    public async Task RealUdp_LoopbackResponder()
    {
        using var responder = new UdpClient(new IPEndPoint(IPAddress.Loopback, 0));
        int port = ((IPEndPoint)responder.Client.LocalEndPoint!).Port;
        using var stop = new CancellationTokenSource(TimeSpan.FromSeconds(10));
        Task server = Task.Run(async () =>
        {
            UdpReceiveResult req = await responder.ReceiveAsync(stop.Token);
            using JsonDocument doc = JsonDocument.Parse(req.Buffer);
            Assert.Equal("LM_DISCOVER", doc.RootElement.GetProperty("type").GetString());
            string nonce = doc.RootElement.GetProperty("nonce").GetString()!;
            byte[] reply = Reply(nonce, Secret, 8888);
            await responder.SendAsync(reply, req.RemoteEndPoint, stop.Token);
        });

        var options = new DiscoveryOptions { Port = port, SendInterval = TimeSpan.FromMilliseconds(200), RoundTimeout = TimeSpan.FromSeconds(5) };
        var discovery = new ServerDiscovery(Secret, options,
            () => new UdpDiscoveryTransport(IPAddress.Loopback), () => new[] { new IPEndPoint(IPAddress.Loopback, port) });

        DiscoveredServer? found = await discovery.RunRoundAsync(stop.Token);
        await server;

        Assert.NotNull(found);
        Assert.Equal(IPAddress.Loopback, found!.Address);
        Assert.Equal(8888, found.TcpPort);
    }

    [Fact]
    public async Task RealUdp_NoResponder_TimesOutWithoutThrowing()
    {
        // Unused loopback port: Windows returns ICMP port-unreachable → must not abort the round.
        int port;
        using (var probe = new UdpClient(new IPEndPoint(IPAddress.Loopback, 0)))
        {
            port = ((IPEndPoint)probe.Client.LocalEndPoint!).Port;
        }

        var options = new DiscoveryOptions { Port = port, SendInterval = TimeSpan.FromMilliseconds(50), RoundTimeout = TimeSpan.FromMilliseconds(400) };
        var discovery = new ServerDiscovery(Secret, options,
            () => new UdpDiscoveryTransport(IPAddress.Loopback), () => new[] { new IPEndPoint(IPAddress.Loopback, port) });

        Assert.Null(await discovery.RunRoundAsync(CancellationToken.None));
    }
}

public class ServerEndpointResolverTests
{
    private static Func<CancellationToken, Task<DiscoveredServer>> Discoverer(Queue<string> hosts, Action? onCall = null)
        => _ =>
        {
            onCall?.Invoke();
            return Task.FromResult(new DiscoveredServer(IPAddress.Parse(hosts.Dequeue()), 8888, 8080, "srv"));
        };

    [Fact]
    public async Task Fixed_NeverDiscovers()
    {
        var r = ServerEndpointResolver.Fixed("192.168.1.10", 9000);
        for (int i = 0; i < 5; i++)
        {
            r.ReportConnectFailed();
        }

        ServerEndpoint e = await r.ResolveAsync(CancellationToken.None);
        Assert.Equal(new ServerEndpoint("192.168.1.10", 9000, false), e);
        Assert.False(r.IsAutoDiscovery);
    }

    [Fact]
    public async Task Auto_UsesCacheThenRediscoversAfterThreeFailures()
    {
        int calls = 0;
        var r = ServerEndpointResolver.Auto(Discoverer(new Queue<string>(new[] { "10.0.0.1", "10.0.0.2" }), () => calls++));
        int discoveringEvents = 0;
        r.Discovering += () => discoveringEvents++;

        Assert.Equal("10.0.0.1", (await r.ResolveAsync(CancellationToken.None)).Host);
        Assert.Equal(1, calls);

        // Reconnect after a drop: cached host first, no discovery.
        r.ReportConnectFailed();
        r.ReportConnectFailed();
        Assert.Equal("10.0.0.1", (await r.ResolveAsync(CancellationToken.None)).Host);
        Assert.Equal(1, calls);

        // Reaching the server resets the counter.
        r.ReportReachable();
        r.ReportConnectFailed();
        r.ReportConnectFailed();
        Assert.Equal("10.0.0.1", (await r.ResolveAsync(CancellationToken.None)).Host);

        // Third consecutive failure → cache dropped → discovery again.
        r.ReportConnectFailed();
        Assert.Null(r.Cached);
        ServerEndpoint e = await r.ResolveAsync(CancellationToken.None);
        Assert.Equal(new ServerEndpoint("10.0.0.2", 8888, true), e);
        Assert.Equal(2, calls);
        Assert.Equal(2, discoveringEvents);
    }

    [Fact]
    public void FromSettings_AutoOrExplicit()
    {
        Assert.True(ServerEndpointResolver.FromSettings(new AgentSettings { ServerHost = "AUTO" }).IsAutoDiscovery);
        Assert.True(ServerEndpointResolver.FromSettings(new AgentSettings { ServerHost = " " }).IsAutoDiscovery);
        Assert.True(ServerEndpointResolver.FromSettings(new AgentSettings()).IsAutoDiscovery); // default is auto
        Assert.False(ServerEndpointResolver.FromSettings(new AgentSettings { ServerHost = "192.168.1.10" }).IsAutoDiscovery);
    }

    [Fact]
    public void ShippedAppSettings_UsesAuto()
    {
        string path = Path.Combine(AppContext.BaseDirectory, AgentSettings.FileName);
        Assert.True(File.Exists(path), path);
        AgentSettings s = AgentSettings.Load(path);
        Assert.Equal("auto", s.ServerHost);
        Assert.Equal(8889, s.DiscoveryPort);
    }
}

public class CommandLineOptionsTests
{
    [Fact]
    public void NoArgs_NoOverrides()
    {
        var o = CommandLineOptions.Parse(new[] { "--test-lock", "--preview-lock" });
        Assert.Null(o.ServerHost);
        Assert.Null(o.ServerPort);
        Assert.Null(o.RoomId);
        Assert.Empty(o.Errors);
    }

    [Theory]
    [InlineData(new[] { "--server", "192.168.1.10" }, "192.168.1.10", null)]
    [InlineData(new[] { "--server", "192.168.1.10:9000" }, "192.168.1.10", 9000)]
    [InlineData(new[] { "--server=lab-server.local:8888" }, "lab-server.local", 8888)]
    [InlineData(new[] { "--SERVER", "auto" }, "auto", null)]
    [InlineData(new[] { "--server", "lab_server-01" }, "lab_server-01", null)]
    [InlineData(new[] { "--server", " 10.0.0.9 : 9000 " }, "10.0.0.9", 9000)]
    public void Server_IsParsed(string[] args, string host, int? port)
    {
        var o = CommandLineOptions.Parse(args);
        Assert.Empty(o.Errors);
        Assert.Equal(host, o.ServerHost);
        Assert.Equal(port, o.ServerPort);
    }

    [Theory]
    [InlineData("--server", "host:0")]
    [InlineData("--server", "host:70000")]
    [InlineData("--server", "host:abc")]
    [InlineData("--server", ":8888")]
    [InlineData("--server", "[fe80::1]:8888")] // IPv6: TCP client / server / multicast are IPv4-only
    [InlineData("--server", "fe80::1")]
    [InlineData("--server", "lab server")]
    [InlineData("--server", "http://10.0.0.1")]
    [InlineData("--server", "-bad-.local")]
    [InlineData("--room", "0")]
    [InlineData("--room", "-1")]
    [InlineData("--room", "abc")]
    public void InvalidValues_AreReportedAndIgnored(string name, string value)
    {
        var o = CommandLineOptions.Parse(new[] { name, value });
        Assert.NotEmpty(o.Errors);
        Assert.Null(o.ServerHost);
        Assert.Null(o.ServerPort);
        Assert.Null(o.RoomId);
    }

    [Fact]
    public void MissingValue_IsReported()
    {
        var o = CommandLineOptions.Parse(new[] { "--server", "--room", "3" });
        Assert.Single(o.Errors);
        Assert.Equal(3, o.RoomId);
        Assert.Null(o.ServerHost);
    }

    [Fact]
    public void Overrides_AreAppliedToSettings()
    {
        var settings = new AgentSettings { ServerHost = "auto", ServerPort = 8888, RoomId = 1 };
        CommandLineOptions.Parse(new[] { "--room=4", "--test-lock", "--server", "10.0.0.9:9999" }).ApplyTo(settings);
        Assert.Equal("10.0.0.9", settings.ServerHost);
        Assert.Equal(9999, settings.ServerPort);
        Assert.Equal(4, settings.RoomId);

        var untouched = new AgentSettings { ServerHost = "192.168.1.10", RoomId = 2 };
        CommandLineOptions.Parse(Array.Empty<string>()).ApplyTo(untouched);
        Assert.Equal("192.168.1.10", untouched.ServerHost);
        Assert.Equal(2, untouched.RoomId);
    }
}
