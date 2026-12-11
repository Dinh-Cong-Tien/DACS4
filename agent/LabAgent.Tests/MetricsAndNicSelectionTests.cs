using System.Net;
using System.Net.NetworkInformation;
using System.Text.Json;
using LabAgent.Monitoring;
using LabAgent.Net;

namespace LabAgent.Tests;

/// <summary>
/// 10/12/2026 – đo trên máy thật: Agent báo IP/MAC của card ảo VMware (192.168.110.1, 00:50:56:C0:00:01) thay vì
/// Wi-Fi, và CPU thấp hơn Task Manager 30–40 % (% Processor Time thay vì % Processor Utility).
/// </summary>
public class MetricsAndNicSelectionTests
{
    private const string Secret = "s3cret";

    private static readonly LocalSubnet Wifi = new(IPAddress.Parse("192.168.1.151"), IPAddress.Parse("255.255.255.0"), false);
    private static readonly LocalSubnet VmNet1 = new(IPAddress.Parse("192.168.110.1"), IPAddress.Parse("255.255.255.0"), true);
    private static readonly LocalSubnet VmNet8 = new(IPAddress.Parse("192.168.245.1"), IPAddress.Parse("255.255.255.0"), true);
    private static readonly IReadOnlyList<LocalSubnet> Subnets = new[] { VmNet8, VmNet1, Wifi };

    // ---------------- ReplyRank ----------------

    [Theory]
    [InlineData("192.168.1.151", 0)] // server on this PC, Wi-Fi address
    [InlineData("192.168.1.20", 0)] // server on another PC of the Wi-Fi subnet
    [InlineData("10.0.5.9", 0)] // not on any local subnet (routed) → trusted like before
    [InlineData("192.168.110.1", 1)] // VMware VMnet1 host-only
    [InlineData("192.168.245.1", 1)] // VMware VMnet8 NAT
    [InlineData("127.0.0.1", 2)]
    public void ReplyRank_PrefersPhysicalOverVirtualOverLoopback(string host, int rank)
        => Assert.Equal(rank, DiscoveryProtocol.ReplyRank(IPAddress.Parse(host), Subnets));

    [Fact]
    public void ReplyRank_AddressOnBothPhysicalAndVirtualSubnet_IsPhysical()
    {
        var overlap = new[] { new LocalSubnet(IPAddress.Parse("10.1.0.5"), IPAddress.Parse("255.255.0.0"), true),
                              new LocalSubnet(IPAddress.Parse("10.1.2.5"), IPAddress.Parse("255.255.255.0"), false) };
        Assert.Equal(0, DiscoveryProtocol.ReplyRank(IPAddress.Parse("10.1.2.9"), overlap));
    }

    [Theory]
    [InlineData("192.168.1.10", "192.168.1.200", "255.255.255.0", true)]
    [InlineData("192.168.1.10", "192.168.2.10", "255.255.255.0", false)]
    [InlineData("10.20.30.40", "10.20.99.1", "255.255.0.0", true)]
    [InlineData("10.20.30.40", "10.21.30.40", "255.255.0.0", false)]
    public void SameSubnet_MasksBothAddresses(string a, string b, string mask, bool same)
        => Assert.Equal(same, DiscoveryProtocol.SameSubnet(IPAddress.Parse(a), IPAddress.Parse(b), IPAddress.Parse(mask)));

    // ---------------- discovery round ----------------

    private static readonly DiscoveryOptions Fast = new()
    {
        SendInterval = TimeSpan.FromMilliseconds(50),
        RoundTimeout = TimeSpan.FromSeconds(3),
        InitialBackoff = TimeSpan.FromMilliseconds(10),
        MaxBackoff = TimeSpan.FromMilliseconds(20),
        BackoffJitter = TimeSpan.Zero,
        LoopbackGrace = TimeSpan.FromMilliseconds(400),
    };

    private static readonly IPEndPoint Target = new(IPAddress.Parse("192.168.1.255"), 8889);

    private static byte[] Reply(string nonce, int port = 8888)
        => JsonSerializer.SerializeToUtf8Bytes(new Dictionary<string, object>
        {
            ["type"] = "LM_SERVER", ["v"] = 1, ["nonce"] = nonce, ["tcpPort"] = port, ["httpPort"] = 8080,
            ["serverName"] = "srv", ["proof"] = DiscoveryProtocol.ComputeProof(Secret, nonce, port),
        });

    private static ServerDiscovery Discovery(params string[] replyHosts)
    {
        var transport = new FakeTransport((nonce, _) =>
            replyHosts.Select(h => (Reply(nonce), new IPEndPoint(IPAddress.Parse(h), 8889))).ToArray());
        return new ServerDiscovery(Secret, Fast, () => transport, () => new[] { Target }, () => Subnets);
    }

    [Fact]
    public async Task VirtualAdapterReplyFirst_PhysicalReplyWins()
    {
        // exactly what happened on DESKTOP-93QRENQ: VMnet1 answered before Wi-Fi
        DiscoveredServer? found = await Discovery("192.168.110.1", "192.168.245.1", "192.168.1.151").RunRoundAsync(CancellationToken.None);
        Assert.Equal(IPAddress.Parse("192.168.1.151"), found?.Address);
    }

    [Fact]
    public async Task PhysicalReplyFirst_IsTakenImmediately()
    {
        var sw = System.Diagnostics.Stopwatch.StartNew();
        DiscoveredServer? found = await Discovery("192.168.1.151", "192.168.110.1").RunRoundAsync(CancellationToken.None);
        Assert.Equal(IPAddress.Parse("192.168.1.151"), found?.Address);
        Assert.True(sw.ElapsedMilliseconds < 350, $"took {sw.ElapsedMilliseconds} ms – a rank-0 reply must not wait for the grace window");
    }

    [Fact]
    public async Task OnlyVirtualReply_IsUsedAfterGrace()
    {
        var sw = System.Diagnostics.Stopwatch.StartNew();
        DiscoveredServer? found = await Discovery("192.168.110.1").RunRoundAsync(CancellationToken.None);
        Assert.Equal(IPAddress.Parse("192.168.110.1"), found?.Address);
        Assert.True(sw.ElapsedMilliseconds < 2000, $"took {sw.ElapsedMilliseconds} ms (round timeout is 3 s)");
    }

    [Fact]
    public async Task VirtualBeatsLoopback()
    {
        DiscoveredServer? found = await Discovery("127.0.0.1", "192.168.110.1").RunRoundAsync(CancellationToken.None);
        Assert.Equal(IPAddress.Parse("192.168.110.1"), found?.Address);
    }

    // ---------------- MAC choice ----------------

    private static MacAddressResolver.NicInfo Nic(string name, string desc, NetworkInterfaceType type, string ip, string mac,
        OperationalStatus status = OperationalStatus.Up)
        => new(name, desc, type, status, new[] { IPAddress.Parse(ip) }, mac);

    private static readonly MacAddressResolver.NicInfo VmNic1 = Nic("VMware Network Adapter VMnet1", "VMware Virtual Ethernet Adapter for VMnet1",
        NetworkInterfaceType.Ethernet, "192.168.110.1", "00:50:56:C0:00:01");
    private static readonly MacAddressResolver.NicInfo WifiNic = Nic("Wi-Fi", "Intel(R) Wi-Fi 6E AX211 160MHz",
        NetworkInterfaceType.Wireless80211, "192.168.1.151", "A4:6B:B6:11:22:33");
    private static readonly MacAddressResolver.NicInfo TailNic = Nic("Tailscale", "Tailscale Tunnel",
        NetworkInterfaceType.Unknown, "100.73.249.82", string.Empty);

    [Fact]
    public void Mac_ConnectedViaPhysicalNic_IsThatNic()
        => Assert.Equal("A4:6B:B6:11:22:33", MacAddressResolver.Choose(new[] { VmNic1, WifiNic }, IPAddress.Parse("192.168.1.151")));

    [Fact]
    public void Mac_ConnectedViaVmwareAdapter_IsThePhysicalNic()
        => Assert.Equal("A4:6B:B6:11:22:33", MacAddressResolver.Choose(new[] { VmNic1, WifiNic }, IPAddress.Parse("192.168.110.1")));

    [Fact]
    public void Mac_ConnectedViaVpnWithoutMac_IsThePhysicalNic()
        => Assert.Equal("A4:6B:B6:11:22:33", MacAddressResolver.Choose(new[] { TailNic, VmNic1, WifiNic }, IPAddress.Parse("100.73.249.82")));

    [Fact]
    public void Mac_Loopback_IsThePhysicalNic()
        => Assert.Equal("A4:6B:B6:11:22:33", MacAddressResolver.Choose(new[] { VmNic1, WifiNic }, IPAddress.Loopback));

    [Fact]
    public void Mac_NoPhysicalNic_KeepsTheMatchedVirtualOne()
        => Assert.Equal("00:50:56:C0:00:01", MacAddressResolver.Choose(new[] { VmNic1 }, IPAddress.Parse("192.168.110.1")));

    [Fact]
    public void Mac_PhysicalNicDown_IsSkipped()
    {
        var down = Nic("Ethernet", "Realtek PCIe GbE", NetworkInterfaceType.Ethernet, "169.254.1.1", "11:22:33:44:55:66", OperationalStatus.Down);
        Assert.Equal("A4:6B:B6:11:22:33", MacAddressResolver.Choose(new[] { down, VmNic1, WifiNic }, IPAddress.Loopback));
    }

    [Fact]
    public void Mac_Nothing_IsZeros()
        => Assert.Equal("00:00:00:00:00:00", MacAddressResolver.Choose(Array.Empty<MacAddressResolver.NicInfo>(), null));

    [Theory]
    [InlineData("VMware Virtual Ethernet Adapter for VMnet8", "VMware Network Adapter VMnet8", true)]
    [InlineData("Hyper-V Virtual Ethernet Adapter", "vEthernet (Default Switch)", true)]
    [InlineData("Tailscale Tunnel", "Tailscale", true)]
    [InlineData("Intel(R) Wi-Fi 6E AX211 160MHz", "Wi-Fi", false)]
    [InlineData("Realtek PCIe GbE Family Controller", "Ethernet", false)]
    public void IsVirtual_ByNameOrDescription(string desc, string name, bool isVirtual)
        => Assert.Equal(isVirtual, MacAddressResolver.IsVirtual(desc, name));

    // ---------------- CPU counter ----------------

    [Fact]
    public void CpuCounter_TaskManagerEquivalentIsTriedFirst()
    {
        Assert.Equal(("Processor Information", "% Processor Utility"), MetricCollector.CpuCounters[0]);
        Assert.Equal(("Processor", "% Processor Time"), MetricCollector.CpuCounters[1]);
    }

    [Theory]
    [InlineData(134.7, 100)] // Utility > 100 % under turbo → clamp
    [InlineData(-1, 0)]
    [InlineData(double.NaN, 0)]
    [InlineData(37.25, 37.3)]
    public void Round_ClampsAndRoundsToOneDecimal(double raw, double expected)
        => Assert.Equal(expected, MetricCollector.Round(raw));
}
