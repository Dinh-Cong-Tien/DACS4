using System.Buffers.Binary;
using System.Drawing;
using System.Drawing.Imaging;
using System.Net;
using System.Net.Sockets;
using LabAgent.Broadcast;
using LabAgent.Net;
using Xunit;

namespace LabAgent.Tests;

/// <summary>v1.8.1 (docs/01 §7.2): lecture over Tailscale / another subnet – unicast copy + RX_HELLO firewall opener.</summary>
public class BroadcastUnicastTests
{
    [Fact]
    public void Parse_KeepsValidDistinctIpv4_SkipsBadOnes()
    {
        var eps = BroadcastSenders.Parse(new[] { "100.73.249.82", "192.168.1.151", "100.73.249.82", "127.0.0.1", "::1", "abc", "", "0.0.0.0" }, 5006);
        Assert.Equal(new[] { "100.73.249.82:5006", "192.168.1.151:5006" }, eps.Select(e => e.ToString()));
    }

    [Theory]
    [InlineData(null)]
    [InlineData(0)]
    [InlineData(70000)]
    public void Parse_BadPort_Empty(int? port)
        => Assert.Empty(BroadcastSenders.Parse(new[] { "10.0.0.1" }, port));

    [Fact]
    public void Parse_NoHosts_Empty() => Assert.Empty(BroadcastSenders.Parse(null, 5006));

    [Fact]
    public void Parse_CapsAt16Hosts()
        => Assert.Equal(16, BroadcastSenders.Parse(Enumerable.Range(1, 30).Select(i => "10.0.0." + i).ToArray(), 5006).Count);

    [Fact]
    public void Payload_OldServer_NoSenders_StillParses()
    {
        BroadcastStartPayload? p = ProtocolJson.TryParse<BroadcastStartPayload>(System.Text.Encoding.UTF8.GetBytes("{\"group\":\"239.255.42.99\",\"port\":5005}"), "t");
        Assert.NotNull(p);
        Assert.Null(p!.SenderHosts);
        Assert.Empty(BroadcastSenders.Parse(p.SenderHosts, p.SenderPort));
    }

    [Fact]
    public void Payload_WithSenders_Parses()
    {
        BroadcastStartPayload? p = ProtocolJson.TryParse<BroadcastStartPayload>(System.Text.Encoding.UTF8.GetBytes(
            "{\"group\":\"239.255.42.99\",\"port\":5005,\"senderHosts\":[\"100.73.249.82\"],\"senderPort\":5006}"), "t");
        Assert.Equal("100.73.249.82:5006", Assert.Single(BroadcastSenders.Parse(p!.SenderHosts, p.SenderPort)).ToString());
    }

    private static int FreeUdpPort()
    {
        using var s = new UdpClient(new IPEndPoint(IPAddress.Loopback, 0));
        return ((IPEndPoint)s.Client.LocalEndPoint!).Port;
    }

    private static byte[] TinyJpeg()
    {
        using var bmp = new Bitmap(16, 16);
        using (Graphics g = Graphics.FromImage(bmp))
        {
            g.Clear(Color.SteelBlue);
        }
        using var ms = new MemoryStream();
        bmp.Save(ms, ImageFormat.Jpeg);
        return ms.ToArray();
    }

    [Fact]
    public async Task Receiver_SendsHello_ThenShowsUnicastFrame()
    {
        // "Admin": socket gửi thẳng nhận RX_HELLO
        using var admin = new UdpClient(new IPEndPoint(IPAddress.Loopback, 0));
        var adminEp = (IPEndPoint)admin.Client.LocalEndPoint!;
        int rxPort = FreeUdpPort();

        var frames = new List<Image>();
        using var gotFrame = new SemaphoreSlim(0);
        using var receiver = new MulticastReceiver(img => { lock (frames) { frames.Add(img); } gotFrame.Release(); });
        receiver.Start(IPAddress.Parse("239.255.42.99"), rxPort, IPAddress.Loopback, new[] { adminEp });
        Assert.True(receiver.IsRunning);

        using var cts = new CancellationTokenSource(TimeSpan.FromSeconds(5));
        UdpReceiveResult hello = await admin.ReceiveAsync(cts.Token);
        Assert.Equal(BroadcastSenders.Hello, hello.Buffer);
        Assert.Equal(rxPort, hello.RemoteEndPoint.Port); // gửi từ đúng socket nhận (cổng 5005 thật) → tường lửa mở đúng luồng

        // Admin trả hình gửi thẳng về đúng địa chỉ đã chào
        byte[] jpeg = TinyJpeg();
        var dg = new byte[12 + jpeg.Length];
        BinaryPrimitives.WriteUInt16BigEndian(dg, FrameAssembler.Magic);
        BinaryPrimitives.WriteUInt32BigEndian(dg.AsSpan(2), 1);
        BinaryPrimitives.WriteUInt16BigEndian(dg.AsSpan(6), 0);
        BinaryPrimitives.WriteUInt16BigEndian(dg.AsSpan(8), 1);
        jpeg.CopyTo(dg, 12);
        await admin.SendAsync(dg, new IPEndPoint(IPAddress.Loopback, rxPort));

        Assert.True(await gotFrame.WaitAsync(TimeSpan.FromSeconds(5)));
        lock (frames)
        {
            Assert.Equal(16, frames[0].Width);
            frames.ForEach(f => f.Dispose());
        }

        receiver.Stop();
        Assert.Empty(receiver.Senders);
    }

    [Fact]
    public async Task Restart_SameGroup_UpdatesSenders()
    {
        using var admin = new UdpClient(new IPEndPoint(IPAddress.Loopback, 0));
        var adminEp = (IPEndPoint)admin.Client.LocalEndPoint!;
        int rxPort = FreeUdpPort();
        using var receiver = new MulticastReceiver(img => img.Dispose());
        receiver.Start(IPAddress.Parse("239.255.42.99"), rxPort, IPAddress.Loopback);
        Assert.Empty(receiver.Senders);
        receiver.Start(IPAddress.Parse("239.255.42.99"), rxPort, IPAddress.Loopback, new[] { adminEp }); // Server gửi lại START
        using var cts = new CancellationTokenSource(TimeSpan.FromSeconds(5));
        UdpReceiveResult hello = await admin.ReceiveAsync(cts.Token);
        Assert.Equal(BroadcastSenders.Hello, hello.Buffer);
    }
}
