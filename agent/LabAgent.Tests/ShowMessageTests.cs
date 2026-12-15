using System.Text;
using LabAgent.Net;
using Xunit;

namespace LabAgent.Tests;

/// <summary>SHOW_MESSAGE (0x0034, docs/01 §3) pure logic: parsing, validation, clamping. Never opens the popup.</summary>
public class ShowMessageTests
{
    private static TeacherMessage? Parse(string json)
        => TeacherMessage.FromPayload(ProtocolJson.TryParse<ShowMessagePayload>(Encoding.UTF8.GetBytes(json), "SHOW_MESSAGE"));

    [Fact]
    public void Opcode_MatchesRegistry()
    {
        Assert.Equal(0x0034, Opcodes.ShowMessage);
        Assert.Equal("SHOW_MESSAGE", Opcodes.Name(Opcodes.ShowMessage));
    }

    [Fact]
    public void V122_AdminAudience_MarksMessageFromAdmin()
    {
        TeacherMessage? admin = Parse("{ \"message\": \"Máy sẽ cập nhật lúc 17h\", \"from\": \"Quản trị\", \"audience\": \"ADMIN\" }");
        Assert.True(admin!.FromAdmin);
        Assert.Equal("Thông báo từ quản trị viên", admin.Title);
        TeacherMessage? teacher = Parse("{ \"message\": \"x\", \"from\": \"GV\" }");
        Assert.False(teacher!.FromAdmin);
        Assert.False(Parse("{ \"message\": \"x\", \"audience\": \"TEACHER\" }")!.FromAdmin);
    }

    [Fact]
    public void SpecExample_ParsesAsIs()
    {
        TeacherMessage? m = Parse("{ \"message\": \"Còn 5 phút nữa hết giờ, các em kiểm tra lại bài\", \"from\": \"Nguyễn Văn A\", \"durationSeconds\": 15 }");
        Assert.Equal(new TeacherMessage("Còn 5 phút nữa hết giờ, các em kiểm tra lại bài", "Nguyễn Văn A", 15), m);
    }

    [Theory]
    [InlineData("1", 5)]
    [InlineData("4", 5)]
    [InlineData("5", 5)]
    [InlineData("60", 60)]
    [InlineData("120", 120)]
    [InlineData("121", 120)]
    [InlineData("100000", 120)]
    [InlineData("0", 5)]
    [InlineData("-30", 5)]
    [InlineData("15.0", 15)]
    [InlineData("29.6", 30)]
    [InlineData("\"45\"", 45)]
    [InlineData("null", 15)]
    public void Duration_IsClampedTo5To120(string json, int expected)
        => Assert.Equal(expected, Parse($"{{\"message\":\"x\",\"durationSeconds\":{json}}}")!.DurationSeconds);

    [Fact]
    public void Duration_Missing_DefaultsTo15()
        => Assert.Equal(15, Parse("{\"message\":\"x\"}")!.DurationSeconds);

    [Theory]
    [InlineData("")]
    [InlineData("{bad")]
    [InlineData("null")]
    [InlineData("{}")]
    [InlineData("{\"message\":\"\"}")]
    [InlineData("{\"message\":\"   \\n\\t \"}")]
    [InlineData("{\"message\":null,\"from\":\"Nguyễn Văn A\"}")]
    [InlineData("{\"message\":\"x\",\"durationSeconds\":\"abc\"}")]
    [InlineData("[1,2]")]
    public void MissingOrMalformed_IsIgnored(string json) => Assert.Null(Parse(json));

    [Fact]
    public void From_MissingOrBlank_UsesDefault()
    {
        Assert.Equal(TeacherMessage.DefaultFrom, Parse("{\"message\":\"x\"}")!.From);
        Assert.Equal(TeacherMessage.DefaultFrom, Parse("{\"message\":\"x\",\"from\":\"  \"}")!.From);
        Assert.Equal("Trần B", Parse("{\"message\":\"x\",\"from\":\" Trần B \\n\"}")!.From);
    }

    [Fact]
    public void Message_IsTrimmed_KeepsLineBreaks_DropsControlChars()
    {
        TeacherMessage m = Parse("{\"message\":\"  Dòng 1\\r\\nDòng\\t2\\u0007\\u0000 \"}")!;
        Assert.Equal("Dòng 1\nDòng 2", m.Message);
    }

    [Fact]
    public void Message_Exactly500_IsKept_Longer_IsTruncated()
    {
        string exact = new('a', 500);
        Assert.Equal(exact, Parse($"{{\"message\":\"{exact}\"}}")!.Message);

        string longer = new('b', 800);
        Assert.Equal(new string('b', 500), Parse($"{{\"message\":\"{longer}\"}}")!.Message);
    }

    [Fact]
    public void Message_Truncation_NeverSplitsASurrogatePair()
    {
        // 499 chars + an emoji (2 UTF-16 units) straddling the 500 limit.
        string text = new string('a', 499) + "\U0001F600" + "tail";
        string result = TeacherMessage.FromPayload(new ShowMessagePayload(text, null, null))!.Message;
        Assert.Equal(new string('a', 499), result);
    }

    [Fact]
    public void Message_VietnameseRoundTrips()
    {
        TeacherMessage m = Parse("{\"message\":\"Các em lưu bài vào ổ D: nhé\",\"from\":\"Lê Thị Ánh\"}")!;
        Assert.Equal("Các em lưu bài vào ổ D: nhé", m.Message);
        Assert.Equal("Lê Thị Ánh", m.From);
    }
}
