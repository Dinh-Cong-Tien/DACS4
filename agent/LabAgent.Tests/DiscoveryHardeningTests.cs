using System.Net;
using System.Net.Sockets;
using System.Text.Json;
using LabAgent.Config;
using LabAgent.Logging;
using LabAgent.Net;

namespace LabAgent.Tests;

/// <summary>Regression tests for the v1.3 discovery review (loopback preference, log throttling, settings repair...).</summary>
public class DiscoveryHardeningTests
{
    private const string Secret = "s3cret";

    private static readonly DiscoveryOptions Fast = new()
    {
        SendInterval = TimeSpan.FromMilliseconds(50),
        RoundTimeout = TimeSpan.FromSeconds(3),
        InitialBackoff = TimeSpan.FromMilliseconds(10),
        MaxBackoff = TimeSpan.FromMilliseconds(20),
        BackoffJitter = TimeSpan.Zero,
        LoopbackGrace = TimeSpan.FromMilliseconds(150),
    };

    private static readonly IPEndPoint Target = new(IPAddress.Parse("192.168.1.255"), 8889);

    private static byte[] Reply(string nonce, string secret, int port = 8888)
        => JsonSerializer.SerializeToUtf8Bytes(new Dictionary<string, object>
        {
            ["type"] = "LM_SERVER", ["v"] = 1, ["nonce"] = nonce, ["tcpPort"] = port, ["httpPort"] = 8080,
            ["serverName"] = "srv", ["proof"] = DiscoveryProtocol.ComputeProof(secret, nonce, port),
        });

    [Fact]
    public async Task LoopbackReply_IsDroppedInFavourOfLanReply()
    {
        // Server on the same PC answers the 127.0.0.1 request first, then the broadcast (source = its LAN IP).
        var lan = new IPEndPoint(IPAddress.Parse("192.168.1.10"), 8889);
        var transport = new FakeTransport((nonce, _) => new[]
        {
            (Reply(nonce, Secret), new IPEndPoint(IPAddress.Loopback, 8889)),
            (Reply(nonce, Secret), lan),
        });
        var discovery = new ServerDiscovery(Secret, Fast, () => transport, () => new[] { Target });

        DiscoveredServer? found = await discovery.RunRoundAsync(CancellationToken.None);

        Assert.Equal(lan.Address, found?.Address);
    }

    [Fact]
    public async Task LoopbackOnly_IsUsedAfterGrace_NotAfterFullRound()
    {
        var transport = new FakeTransport((nonce, _) => new[] { (Reply(nonce, Secret), new IPEndPoint(IPAddress.Loopback, 8889)) });
        var discovery = new ServerDiscovery(Secret, Fast, () => transport, () => new[] { Target });

        var sw = System.Diagnostics.Stopwatch.StartNew();
        DiscoveredServer? found = await discovery.RunRoundAsync(CancellationToken.None);

        Assert.Equal(IPAddress.Loopback, found?.Address);
        Assert.True(sw.ElapsedMilliseconds < 2000, $"took {sw.ElapsedMilliseconds} ms (round timeout is 3 s)");
    }

    [Fact]
    public async Task ProofMismatch_IsCountedAndIgnored()
    {
        var transport = new FakeTransport((nonce, _) => new[] { (Reply(nonce, "other-secret"), new IPEndPoint(IPAddress.Parse("10.0.0.7"), 8889)) });
        var options = new DiscoveryOptions { SendInterval = TimeSpan.FromMilliseconds(50), RoundTimeout = TimeSpan.FromMilliseconds(300) };
        var discovery = new ServerDiscovery(Secret, options, () => transport, () => new[] { Target });

        Assert.Null(await discovery.RunRoundAsync(CancellationToken.None));
        Assert.True(discovery.ProofMismatchCount >= 1);
    }

    [Fact]
    public async Task TransportFactoryFailure_EndsRoundWithoutThrowing()
    {
        var discovery = new ServerDiscovery(Secret, Fast,
            () => throw new SocketException((int)SocketError.AddressFamilyNotSupported), () => new[] { Target });
        Assert.Null(await discovery.RunRoundAsync(CancellationToken.None));
    }

    [Fact]
    public async Task TargetsFailure_FallsBackToBroadcastAndLoopback()
    {
        var transport = new FakeTransport((_, _) => Array.Empty<(byte[], IPEndPoint)>());
        var options = new DiscoveryOptions { Port = 8889, SendInterval = TimeSpan.FromMilliseconds(50), RoundTimeout = TimeSpan.FromMilliseconds(200) };
        var discovery = new ServerDiscovery(Secret, options, () => transport, () => throw new InvalidOperationException("boom"));

        Assert.Null(await discovery.RunRoundAsync(CancellationToken.None));
        lock (transport.Sent)
        {
            Assert.Contains(new IPEndPoint(IPAddress.Broadcast, 8889), transport.Sent);
            Assert.Contains(new IPEndPoint(IPAddress.Loopback, 8889), transport.Sent);
        }
    }

    [Fact]
    public void BackoffJitter_StaysWithinBounds()
    {
        var o = new DiscoveryOptions();
        var rng = new Random(42);
        for (int i = 0; i < 200; i++)
        {
            TimeSpan d = ServerDiscovery.BackoffWithJitter(5, o, rng);
            Assert.InRange(d.TotalMilliseconds, 10_000, 10_999);
        }

        Assert.Equal(TimeSpan.FromSeconds(2), ServerDiscovery.BackoffWithJitter(1, new DiscoveryOptions { BackoffJitter = TimeSpan.Zero }, rng));
    }

    [Fact]
    public async Task RealUdp_CancellationDuringRound_ReturnsPromptly()
    {
        // Agent exit while discovering must not hang (AgentClient.Dispose waits only 2 s for its loop).
        int port;
        using (var probe = new UdpClient(new IPEndPoint(IPAddress.Loopback, 0)))
        {
            port = ((IPEndPoint)probe.Client.LocalEndPoint!).Port;
        }

        var options = new DiscoveryOptions { Port = port, SendInterval = TimeSpan.FromMilliseconds(100), RoundTimeout = TimeSpan.FromSeconds(30) };
        var discovery = new ServerDiscovery(Secret, options,
            () => new UdpDiscoveryTransport(IPAddress.Loopback), () => new[] { new IPEndPoint(IPAddress.Loopback, port) });

        using var cts = new CancellationTokenSource(TimeSpan.FromMilliseconds(300));
        var sw = System.Diagnostics.Stopwatch.StartNew();
        await Assert.ThrowsAnyAsync<OperationCanceledException>(() => discovery.DiscoverAsync(cts.Token));
        Assert.True(sw.ElapsedMilliseconds < 2000, $"took {sw.ElapsedMilliseconds} ms");
    }

    [Fact]
    public async Task ManyRounds_DisposeEveryTransport()
    {
        var created = new List<CountingTransport>();
        var discovery = new ServerDiscovery(Secret,
            new DiscoveryOptions { SendInterval = TimeSpan.FromMilliseconds(10), RoundTimeout = TimeSpan.FromMilliseconds(30) },
            () =>
            {
                var t = new CountingTransport();
                created.Add(t);
                return t;
            },
            () => new[] { Target });

        for (int i = 0; i < 20; i++)
        {
            Assert.Null(await discovery.RunRoundAsync(CancellationToken.None));
        }

        Assert.Equal(20, created.Count);
        Assert.All(created, t => Assert.True(t.Disposed));
    }

    [Fact]
    public void LocalInterfaces_NeverThrow_AndHaveRealMasks()
    {
        foreach ((IPAddress address, IPAddress mask) in DiscoveryProtocol.LocalIPv4Interfaces())
        {
            Assert.Equal(AddressFamily.InterNetwork, address.AddressFamily);
            Assert.NotEqual(IPAddress.Any, mask);
        }
    }

    private sealed class CountingTransport : IDiscoveryTransport
    {
        public bool Disposed { get; private set; }

        public Task SendAsync(byte[] datagram, IPEndPoint target, CancellationToken ct) => Task.CompletedTask;

        public async Task<(byte[] Data, IPEndPoint Remote)> ReceiveAsync(CancellationToken ct)
        {
            await Task.Delay(Timeout.Infinite, ct);
            throw new InvalidOperationException("unreachable");
        }

        public void Dispose() => Disposed = true;
    }
}

public class AgentClientDiscoveryTests
{
    [Fact]
    public void FailureLogging_IsRateLimited()
    {
        Assert.True(AgentClient.ShouldLogFailure(1));
        Assert.True(AgentClient.ShouldLogFailure(3));
        Assert.False(AgentClient.ShouldLogFailure(4));
        Assert.False(AgentClient.ShouldLogFailure(19));
        Assert.True(AgentClient.ShouldLogFailure(20));
        Assert.Equal(3 + 5, Enumerable.Range(1, 100).Count(AgentClient.ShouldLogFailure));
    }

    [Fact]
    public async Task Dispose_WhileDiscovering_DoesNotHang()
    {
        var discoveryStarted = new TaskCompletionSource(TaskCreationOptions.RunContinuationsAsynchronously);
        var resolver = ServerEndpointResolver.Auto(async ct =>
        {
            discoveryStarted.TrySetResult();
            await Task.Delay(Timeout.Infinite, ct);
            throw new InvalidOperationException("unreachable");
        });
        string? status = null;
        var client = new AgentClient(new AgentSettings(), Task.FromResult<HardwareSpecsDto?>(null), null, "test", resolver);
        client.StatusChanged += s => status = s;
        client.Start();
        await discoveryStarted.Task.WaitAsync(TimeSpan.FromSeconds(5));

        var sw = System.Diagnostics.Stopwatch.StartNew();
        client.Dispose();

        Assert.True(sw.ElapsedMilliseconds < 1000, $"Dispose took {sw.ElapsedMilliseconds} ms");
        Assert.Equal("Đang tìm máy chủ trong mạng LAN...", status);
        Assert.False(client.IsReady);
    }
}

public class LogThrottleTests
{
    [Fact]
    public void SameKey_LoggedOncePerInterval_OtherKeysIndependent()
    {
        long now = 0;
        var t = new LogThrottle(TimeSpan.FromMinutes(5), () => now);
        Assert.True(t.ShouldLog("a"));
        Assert.False(t.ShouldLog("a"));
        Assert.True(t.ShouldLog("b"));
        now += 299_999;
        Assert.False(t.ShouldLog("a"));
        now += 1;
        Assert.True(t.ShouldLog("a"));
    }

    [Fact]
    public void ManyKeys_DoNotGrowWithoutBound()
    {
        var t = new LogThrottle(TimeSpan.FromHours(1), () => 0);
        for (int i = 0; i < 10_000; i++)
        {
            Assert.True(t.ShouldLog("ip" + i));
        }
    }
}

public class AgentSettingsNormalizeTests
{
    [Theory]
    [InlineData("192.168.1.10:9000", "192.168.1.10", 9000, 1)]
    [InlineData(" 192.168.1.10 ", "192.168.1.10", 8888, 0)]
    [InlineData("lab-server", "lab-server", 8888, 0)]
    [InlineData("Auto", "auto", 8888, 0)]
    [InlineData(null, "auto", 8888, 0)]
    [InlineData("fe80::1", "auto", 8888, 1)]        // IPv6 can never connect (IPv4-only client) → discovery
    [InlineData("lab server", "auto", 8888, 1)]
    [InlineData("10.0.0.1:99999", "auto", 8888, 1)]
    public void ServerHost_IsRepaired(string? configured, string host, int port, int problems)
    {
        var s = new AgentSettings { ServerHost = configured!, ServerPort = 8888 };
        IReadOnlyList<string> p = s.Normalize();
        Assert.Equal(host, s.ServerHost);
        Assert.Equal(port, s.ServerPort);
        Assert.Equal(problems, p.Count);
    }

    [Fact]
    public void OutOfRangeValues_AreReset()
    {
        var s = new AgentSettings { ServerPort = 0, DiscoveryPort = 70000, MulticastPort = -1, RoomId = -3, SecretToken = null!, MulticastGroup = null! };
        Assert.Equal(4, s.Normalize().Count);
        Assert.Equal(8888, s.ServerPort);
        Assert.Equal(8889, s.DiscoveryPort);
        Assert.Equal(5005, s.MulticastPort);
        Assert.Equal(0, s.RoomId);
        Assert.Equal(string.Empty, s.SecretToken);
        Assert.Equal("239.255.42.99", s.MulticastGroup);
    }

    [Fact]
    public void Load_RepairsJsonNullsAndHostWithPort()
    {
        string path = Path.Combine(Path.GetTempPath(), $"labagent-settings-{Guid.NewGuid():N}.json");
        File.WriteAllText(path, "{ \"ServerHost\": \"10.1.2.3:7000\", \"SecretToken\": null, \"DiscoveryPort\": 0, }");
        try
        {
            AgentSettings s = AgentSettings.Load(path);
            Assert.Equal("10.1.2.3", s.ServerHost);
            Assert.Equal(7000, s.ServerPort);
            Assert.Equal(string.Empty, s.SecretToken);
            Assert.Equal(8889, s.DiscoveryPort);
        }
        finally
        {
            File.Delete(path);
        }
    }

    [Fact]
    public void CommandLine_OverridesNormalizedSettings()
    {
        var s = new AgentSettings { ServerHost = "10.0.0.1:7000" };
        s.Normalize();
        CommandLineOptions.Parse(new[] { "--server", "auto", "--room", "7" }).ApplyTo(s);
        Assert.True(AgentSettings.IsAutoHost(s.ServerHost));
        Assert.Equal(7, s.RoomId);
        Assert.True(ServerEndpointResolver.FromSettings(s).IsAutoDiscovery);
    }
}
