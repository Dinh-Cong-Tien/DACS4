using LabAgent.Monitoring;
using LabAgent.Net;

namespace LabAgent.Tests;

/// <summary>v1.7 message levels / acknowledgement and the reboot / shutdown countdown (docs/01 §3).</summary>
[Collection("AgentTerms")] // reads AgentTerms.Current (TermsTests changes it)
public class MessageAndPowerTests
{
    private static TeacherMessage Msg(string json)
        => TeacherMessage.FromPayload(ProtocolJson.Parse<ShowMessagePayload>(System.Text.Encoding.UTF8.GetBytes(json)))!;

    [Fact]
    public void OldPayload_InfoNoAck()
    {
        TeacherMessage m = Msg("{\"message\":\"Xin chào\",\"from\":\"GV\",\"durationSeconds\":15}");
        Assert.Equal(MessageLevel.Info, m.Level);
        Assert.Null(m.MessageId);
        Assert.False(m.CanAck);
        Assert.True(m.AutoCloses);
        Assert.Equal("Đóng", m.ButtonText);
        Assert.Equal("Thông báo từ người quản lý", m.Title);
        Assert.Equal("Tự đóng sau 9 giây", m.FooterText(9));
    }

    [Fact]
    public void Warning_WithId_AckButton()
    {
        TeacherMessage m = Msg("{\"message\":\"Lưu bài\",\"from\":\"GV\",\"durationSeconds\":30,\"messageId\":\"m-0a1b2c3d4e5f\",\"level\":\"warning\"}");
        Assert.Equal(MessageLevel.Warning, m.Level);
        Assert.True(m.CanAck);
        Assert.True(m.AutoCloses);
        Assert.Equal("Đã hiểu", m.ButtonText);
        Assert.Equal("Nhắc nhở từ người quản lý", m.Title);
    }

    [Fact]
    public void Urgent_StaysUntilAck()
    {
        TeacherMessage m = Msg("{\"message\":\"Dừng làm bài\",\"messageId\":\"m-1\",\"level\":\"URGENT\"}");
        Assert.True(m.RequiresAck);
        Assert.False(m.AutoCloses);
        Assert.Equal("Thông báo khẩn từ người quản lý", m.Title);
        Assert.Contains("Đã hiểu", m.FooterText(0));
    }

    [Theory]
    [InlineData(null, null)]
    [InlineData("  ", null)]
    [InlineData("m-ok", "m-ok")]
    [InlineData("có dấu", null)]
    [InlineData("m-12345678901234567890123456789012345678901", null)] // > 40
    public void MessageId_Cleaned(string? raw, string? expected) => Assert.Equal(expected, TeacherMessage.CleanMessageId(raw));

    [Fact]
    public void AckPayload_Serialized()
    {
        string json = System.Text.Encoding.UTF8.GetString(ProtocolJson.Serialize(new MessageAckPayload("m-1")));
        Assert.Equal("{\"messageId\":\"m-1\"}", json);
    }

    [Fact]
    public void Power_CountdownMessage()
    {
        PowerPayload p = ProtocolJson.Parse<PowerPayload>("{\"delaySeconds\":60,\"from\":\"Quản trị\",\"message\":\"Bảo trì\"}"u8.ToArray())!;
        TeacherMessage m = TeacherMessage.ForPower(TeacherMessage.ShutdownAction, p);
        Assert.True(m.IsPower);
        Assert.False(m.CanAck);
        Assert.True(m.AutoCloses);
        Assert.Equal(60, m.DurationSeconds);
        Assert.Equal("Máy sắp tắt", m.Title);
        Assert.Equal("Tắt máy sau 01:05 – lưu bài ngay", m.FooterText(65));
        Assert.Equal("Bảo trì", m.Message);
        Assert.Equal("Quản trị", m.From);
    }

    [Fact]
    public void Power_Defaults()
    {
        TeacherMessage m = TeacherMessage.ForPower(TeacherMessage.RebootAction, null);
        Assert.Equal(5, TeacherMessage.PowerDelaySeconds(null));
        Assert.Equal(5, m.DurationSeconds);
        Assert.Equal("Máy sắp khởi động lại", m.Title);
        Assert.Equal("Người quản lý", m.From);
        Assert.Equal(600, TeacherMessage.PowerDelaySeconds(new PowerPayload(9999, null, null)));
        Assert.Equal(0, TeacherMessage.PowerDelaySeconds(new PowerPayload(-3, null, null)));
    }

    [Fact]
    public void ShutdownArguments_SafeAndClamped()
    {
        Assert.Equal("/s /t 60 /c \"GV: lưu bài\"", PowerCommands.BuildArguments(false, 60, "GV: lưu bài"));
        Assert.Equal("/r /t 600 /c \"Hybrid LabMaster: khởi động lại\"", PowerCommands.BuildArguments(true, 5000, null));
        Assert.Equal("/s /t 0 /c \"a b\"", PowerCommands.BuildArguments(false, -1, "a\" b\r\n"));
        Assert.Equal(200, PowerCommands.SanitizeComment(new string('x', 300)).Length);
    }
}
