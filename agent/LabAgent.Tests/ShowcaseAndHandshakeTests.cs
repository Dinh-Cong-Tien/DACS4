using System.Text;
using System.Text.Json;
using LabAgent.Net;
using LabAgent.Remote;
using Xunit;

namespace LabAgent.Tests;

/// <summary>v1.6: START_REMOTE {showcase} label (docs/01 §3, docs/04 §5.2) and HANDSHAKE_REQ.windowsUser.</summary>
[Collection("AgentTerms")] // reads AgentTerms.Current
public class ShowcaseAndHandshakeTests
{
    [Theory]
    [InlineData("{\"showcase\":true}", true)]
    [InlineData("{\"showcase\":false}", false)]
    [InlineData("{\"showcase\":\"true\"}", false)]
    [InlineData("{\"showcase\":1}", false)]
    [InlineData("{}", false)]
    [InlineData("[]", false)]
    [InlineData("true", false)]
    [InlineData("{not json", false)]
    [InlineData("", false)]
    public void IsShowcase_OnlyLiteralTrue(string payload, bool expected)
        => Assert.Equal(expected, StartRemotePayload.IsShowcase(Encoding.UTF8.GetBytes(payload)));

    [Fact]
    public void Indicator_DefaultText_IsNormal()
    {
        var s = new RemoteIndicatorState();
        s.StartRemote();
        Assert.False(s.Showcase);
        Assert.Equal(RemoteIndicatorState.NormalText, s.Text);
        Assert.Equal("Người quản lý đang xem và điều khiển màn hình", s.Text);
    }

    [Fact]
    public void Indicator_Showcase_ChangesText()
    {
        var s = new RemoteIndicatorState();
        s.StartRemote(showcase: true);
        Assert.True(s.Showcase);
        Assert.Equal("Màn hình của bạn đang được trình chiếu cho cả phòng", s.Text);
        Assert.True(s.BadgeVisible);
        Assert.True(s.TryConsumeBalloon());
    }

    [Fact]
    public void Indicator_RepeatWithShowcase_OnlyUpdatesText_AndAnnouncesOnce()
    {
        var s = new RemoteIndicatorState();
        s.StartRemote();
        Assert.True(s.TryConsumeBalloon());

        s.StartRemote(showcase: true);   // same session became a showcase: tell the student again
        Assert.True(s.RemoteActive);
        Assert.Equal(RemoteIndicatorState.ShowcaseText, s.Text);
        Assert.True(s.TryConsumeBalloon());

        s.StartRemote(showcase: true);   // repeat: nothing new
        Assert.False(s.TryConsumeBalloon());

        s.StartRemote(showcase: false);  // showcase over, remote continues
        Assert.True(s.RemoteActive);
        Assert.Equal(RemoteIndicatorState.NormalText, s.Text);
        Assert.False(s.TryConsumeBalloon());
    }

    [Fact]
    public void Indicator_StopOrDisconnectOrFailSafe_ResetsShowcase()
    {
        var s = new RemoteIndicatorState();
        s.StartRemote(true);
        s.StopRemote();
        Assert.False(s.Showcase);

        s.StartRemote(true);
        s.SetConnected(false);
        Assert.False(s.Showcase);

        s.StartRemote(true);
        s.FailSafe();
        Assert.False(s.Showcase);
        s.StartRemote();
        Assert.Equal(RemoteIndicatorState.NormalText, s.Text);
    }

    [Fact]
    public void Indicator_ShowcaseWhileLocked_BalloonDeferred()
    {
        var s = new RemoteIndicatorState();
        s.SetScreenState(locked: true, kiosk: false);
        s.StartRemote(true);
        Assert.False(s.BadgeVisible);
        Assert.False(s.TryConsumeBalloon());
        s.SetScreenState(false, false);
        Assert.True(s.TryConsumeBalloon());
    }

    [Theory]
    [InlineData(null, null)]
    [InlineData("", null)]
    [InlineData("   ", null)]
    [InlineData("sv102220001", "sv102220001")]
    [InlineData("  sv01  ", "sv01")]
    [InlineData("VKU\\sv01", "sv01")]
    [InlineData("Nguyễn Văn A", "Nguyễn Văn A")]
    public void CleanWindowsUser(string? input, string? expected)
        => Assert.Equal(expected, HandshakeRequest.CleanWindowsUser(input));

    [Fact]
    public void CleanWindowsUser_TruncatesTo100_WithoutSplittingSurrogates()
    {
        Assert.Equal(100, HandshakeRequest.CleanWindowsUser(new string('u', 150))!.Length);
        string emoji = new string('u', 99) + "😀" + "tail";
        Assert.Equal(99, HandshakeRequest.CleanWindowsUser(emoji)!.Length);
    }

    [Fact]
    public void Handshake_SerializesWindowsUser()
    {
        var req = new HandshakeRequest("00:1A:2B:3C:4D:5E", "LAB01-PC05", "T", 1, "1.6.0", null, "sv102220001");
        using JsonDocument doc = JsonDocument.Parse(ProtocolJson.Serialize(req));
        Assert.Equal("sv102220001", doc.RootElement.GetProperty("windowsUser").GetString());

        var old = new HandshakeRequest("00:1A:2B:3C:4D:5E", "LAB01-PC05", "T", 1, "1.6.0", null);
        using JsonDocument doc2 = JsonDocument.Parse(ProtocolJson.Serialize(old));
        Assert.Equal(JsonValueKind.Null, doc2.RootElement.GetProperty("windowsUser").ValueKind);
    }
}
