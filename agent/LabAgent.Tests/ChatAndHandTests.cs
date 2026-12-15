using System.Text;
using System.Text.Json;
using LabAgent.Chat;
using LabAgent.Core;
using LabAgent.Net;
using Xunit;

namespace LabAgent.Tests;

/// <summary>v1.11 "Nhắn giảng viên & Giơ tay" (docs/01 0x0037–0x0039, docs/04 §16). Pure logic only – no Forms, no network.</summary>
public class ChatAndHandTests
{
    private static readonly AgentTerms Lab = new("LAB", "giảng viên", "sinh viên", "buổi học", "bài thi", "mã sinh viên");

    private static JsonElement Json(object payload)
        => JsonDocument.Parse(ProtocolJson.Serialize(payload)).RootElement;

    // ---- opcodes ----

    [Fact]
    public void Opcodes_MatchRegistry()
    {
        Assert.Equal(0x0037, Opcodes.StudentMessage);
        Assert.Equal(0x0038, Opcodes.HandRaise);
        Assert.Equal(0x0039, Opcodes.HandState);
        Assert.Equal("STUDENT_MESSAGE", Opcodes.Name(Opcodes.StudentMessage));
        Assert.Equal("HAND_RAISE", Opcodes.Name(Opcodes.HandRaise));
        Assert.Equal("HAND_STATE", Opcodes.Name(Opcodes.HandState));
    }

    // ---- STUDENT_MESSAGE ----

    [Fact]
    public void StudentMessage_TrimsText_AndAddsIdentityAndReply()
    {
        StudentMessagePayload? p = StudentMessagePayload.Create("  Thầy ơi em không chạy được file main.cpp \r\n ",
            "m-0a1b2c3d4e5f", new StudentIdentity("2251220001", "Nguyễn Văn An"));
        Assert.NotNull(p);
        JsonElement j = Json(p!);
        Assert.Equal("Thầy ơi em không chạy được file main.cpp", j.GetProperty("text").GetString());
        Assert.Equal("m-0a1b2c3d4e5f", j.GetProperty("replyTo").GetString());
        Assert.Equal("2251220001", j.GetProperty("studentCode").GetString());
        Assert.Equal("Nguyễn Văn An", j.GetProperty("studentName").GetString());
    }

    [Fact]
    public void StudentMessage_v122_ToAdmin_AddsTo_TeacherOmitsIt()
    {
        string toAdmin = Encoding.UTF8.GetString(ProtocolJson.Serialize(StudentMessagePayload.Create("Máy lỗi", null, null, toAdmin: true)!));
        Assert.Equal("{\"text\":\"Máy lỗi\",\"to\":\"ADMIN\"}", toAdmin);
        string toTeacher = Encoding.UTF8.GetString(ProtocolJson.Serialize(StudentMessagePayload.Create("Máy lỗi", null, null)!));
        Assert.DoesNotContain("\"to\"", toTeacher);
        Assert.Equal("Nhắn quản trị viên…", ChatTrayRules.AdminChatMenuText);
        Assert.Equal("Nhắn quản trị viên…", ChatTrayRules.Compute(true, false, false).AdminChatItemText);
    }

    [Fact]
    public void StudentMessage_OptionalFieldsOmitted_WhenNull()
    {
        StudentMessagePayload? p = StudentMessagePayload.Create("Xin chào", null, null);
        string json = Encoding.UTF8.GetString(ProtocolJson.Serialize(p!));
        Assert.Equal("{\"text\":\"Xin chào\"}", json);
    }

    [Theory]
    [InlineData(null)]
    [InlineData("")]
    [InlineData("   \r\n\t ")]
    public void StudentMessage_Empty_ReturnsNull(string? text)
        => Assert.Null(StudentMessagePayload.Create(text, "m-1", null));

    [Fact]
    public void StudentMessage_CutTo500()
    {
        StudentMessagePayload? p = StudentMessagePayload.Create(new string('a', 650), null, null);
        Assert.Equal(StudentMessagePayload.MaxTextLength, p!.Text.Length);
    }

    [Fact]
    public void StudentMessage_CutNeverSplitsSurrogatePair()
    {
        string text = new string('a', 499) + "😀" + "tail";
        StudentMessagePayload? p = StudentMessagePayload.Create(text, null, null);
        Assert.Equal(499, p!.Text.Length);
        Assert.False(char.IsHighSurrogate(p.Text[^1]));
    }

    [Fact]
    public void StudentMessage_KeepsLineBreaks_RemovesControlChars()
    {
        StudentMessagePayload? p = StudentMessagePayload.Create("dòng 1\r\ndòng\u0007 2", null, null);
        Assert.Equal("dòng 1\ndòng 2", p!.Text);
    }

    [Fact]
    public void StudentMessage_InvalidReplyTo_Dropped()
    {
        StudentMessagePayload? p = StudentMessagePayload.Create("ok", "id with spaces", null);
        Assert.Null(p!.ReplyTo);
        Assert.False(Json(p).TryGetProperty("replyTo", out _));
    }

    [Fact]
    public void StudentMessage_BlankIdentity_Omitted()
    {
        StudentMessagePayload? p = StudentMessagePayload.Create("ok", null, new StudentIdentity(" ", ""));
        JsonElement j = Json(p!);
        Assert.False(j.TryGetProperty("studentCode", out _));
        Assert.False(j.TryGetProperty("studentName", out _));
    }

    // ---- HAND_RAISE ----

    [Fact]
    public void HandRaise_WithNote()
    {
        JsonElement j = Json(HandRaisePayload.Create(true, "  Lỗi biên dịch "));
        Assert.True(j.GetProperty("raised").GetBoolean());
        Assert.Equal("Lỗi biên dịch", j.GetProperty("note").GetString());
    }

    [Fact]
    public void HandRaise_NoteCutTo100_SingleLine()
    {
        HandRaisePayload p = HandRaisePayload.Create(true, "a\nb" + new string('x', 200));
        Assert.Equal(HandRaisePayload.MaxNoteLength, p.Note!.Length);
        Assert.StartsWith("a b", p.Note);
    }

    [Fact]
    public void HandRaise_EmptyNote_Omitted()
        => Assert.Equal("{\"raised\":true}", Encoding.UTF8.GetString(ProtocolJson.Serialize(HandRaisePayload.Create(true, "  "))));

    [Fact]
    public void HandRaise_Lower_DropsNote()
        => Assert.Equal("{\"raised\":false}", Encoding.UTF8.GetString(ProtocolJson.Serialize(HandRaisePayload.Create(false, "abc"))));

    // ---- HAND_STATE parsing ----

    [Fact]
    public void HandState_ParsesSpecExample()
    {
        byte[] json = Encoding.UTF8.GetBytes("{ \"raised\": false, \"position\": 0, \"loweredBy\": \"Nguyễn Thị Giảng Viên\", \"reason\": \"TEACHER\" }");
        HandUpdate? u = HandUpdate.FromPayload(ProtocolJson.Parse<HandStatePayload>(json));
        Assert.Equal(new HandUpdate(false, 0, "Nguyễn Thị Giảng Viên", HandReason.Teacher), u);
    }

    [Fact]
    public void HandState_PositionAsDouble_AndClamped()
    {
        HandUpdate? u = HandUpdate.FromPayload(ProtocolJson.Parse<HandStatePayload>(Encoding.UTF8.GetBytes("{\"raised\":true,\"position\":2.0,\"reason\":\"sync\"}")));
        Assert.Equal(2, u!.Position);
        Assert.Equal(HandReason.Sync, u.Reason);
        Assert.Equal(0, HandUpdate.FromPayload(new HandStatePayload(true, -5, null, null))!.Position);
        Assert.Equal(HandUpdate.MaxPosition, HandUpdate.FromPayload(new HandStatePayload(true, 1e9, null, null))!.Position);
        Assert.Equal(0, HandUpdate.FromPayload(new HandStatePayload(false, 3, null, "SELF"))!.Position);
    }

    [Fact]
    public void HandState_MissingRaised_Ignored()
    {
        Assert.Null(HandUpdate.FromPayload(null));
        Assert.Null(HandUpdate.FromPayload(new HandStatePayload(null, 1, null, "SYNC")));
    }

    [Theory]
    [InlineData("SELF", HandReason.Self)]
    [InlineData("TEACHER", HandReason.Teacher)]
    [InlineData("SESSION_END", HandReason.SessionEnd)]
    [InlineData("SYNC", HandReason.Sync)]
    [InlineData("WHATEVER", HandReason.Unknown)]
    [InlineData(null, HandReason.Unknown)]
    public void HandState_Reasons(string? reason, HandReason expected)
        => Assert.Equal(expected, HandUpdate.ParseReason(reason));

    // ---- hand state transitions ----

    [Fact]
    public void Hand_RaiseThenPositionUpdates()
    {
        var hand = new HandState();
        Assert.Equal(HandEffect.None, hand.Apply(new HandUpdate(true, 3, null, HandReason.Self), Lab));
        Assert.Equal(new HandStatus(true, 3), hand.Current);
        hand.Apply(new HandUpdate(true, 1, null, HandReason.Unknown), Lab); // queue moved
        Assert.Equal(new HandStatus(true, 1), hand.Current);
        Assert.Equal("✋ Đang chờ hỗ trợ · thứ 1", HandState.BadgeText(hand.Current));
    }

    [Fact]
    public void Hand_LoweredByTeacher_Notifies()
    {
        var hand = new HandState();
        hand.Apply(new HandUpdate(true, 2, null, HandReason.Self), Lab);
        HandEffect e = hand.Apply(new HandUpdate(false, 0, "Cô Lan", HandReason.Teacher), Lab);
        Assert.Equal("Giảng viên đã thấy yêu cầu của bạn", e.Toast);
        Assert.Equal(HandStatus.Lowered, hand.Current);
    }

    [Fact]
    public void Hand_LoweredBySelf_NoNotice()
    {
        var hand = new HandState();
        hand.Apply(new HandUpdate(true, 1, null, HandReason.Self), Lab);
        Assert.Null(hand.Apply(new HandUpdate(false, 0, null, HandReason.Self), Lab).Toast);
        Assert.False(hand.Current.Raised);
    }

    [Fact]
    public void Hand_SessionEnd_LowersWithNotice()
    {
        var hand = new HandState();
        hand.Apply(new HandUpdate(true, 1, null, HandReason.Self), Lab);
        HandEffect e = hand.Apply(new HandUpdate(false, 0, null, HandReason.SessionEnd), Lab);
        Assert.Equal("Buổi học đã kết thúc – đã hạ tay.", e.Toast);
        Assert.False(hand.Current.Raised);
    }

    [Fact]
    public void Hand_TeacherLower_WhenNotRaised_NoNotice()
    {
        var hand = new HandState();
        Assert.Null(hand.Apply(new HandUpdate(false, 0, "x", HandReason.Teacher), Lab).Toast);
    }

    [Fact]
    public void Hand_ResetOnDisconnect_ThenSyncRestores()
    {
        var hand = new HandState();
        hand.Apply(new HandUpdate(true, 4, null, HandReason.Self), Lab);
        hand.Reset();
        Assert.Equal(HandStatus.Lowered, hand.Current);
        HandEffect e = hand.Apply(new HandUpdate(true, 2, null, HandReason.Sync), Lab);
        Assert.Null(e.Toast);
        Assert.Equal(new HandStatus(true, 2), hand.Current);
    }

    [Fact]
    public void Hand_SyncLowered_NoNotice()
    {
        var hand = new HandState();
        hand.Apply(new HandUpdate(true, 1, null, HandReason.Self), Lab);
        Assert.Null(hand.Apply(new HandUpdate(false, 0, null, HandReason.Sync), Lab).Toast);
        Assert.False(hand.Current.Raised);
    }

    [Fact]
    public void BadgeText_UnknownPosition()
        => Assert.Equal("✋ Đang chờ hỗ trợ", HandState.BadgeText(new HandStatus(true, 0)));

    // ---- throttle ----

    [Fact]
    public void Throttle_TwoSeconds()
    {
        var t = new SendThrottle();
        Assert.True(t.TryAcquire(10_000));
        Assert.False(t.TryAcquire(10_500));
        Assert.False(t.TryAcquire(11_999));
        Assert.True(t.TryAcquire(12_000));
        Assert.False(t.TryAcquire(13_000));
    }

    [Fact]
    public void Throttle_RejectedAttempt_DoesNotExtendWindow()
    {
        var t = new SendThrottle(2000);
        Assert.True(t.TryAcquire(0));
        Assert.False(t.TryAcquire(1900));
        Assert.True(t.TryAcquire(2000)); // measured from the last send, not the last attempt
    }

    [Fact]
    public void Throttle_FirstSend_AlwaysAllowed_EvenAtTickZeroOrNegative()
        => Assert.True(new SendThrottle().TryAcquire(-5));

    // ---- chat log ----

    [Fact]
    public void ChatLog_KeepsArrivalOrder_NotClockOrder()
    {
        var log = new ChatLog();
        DateTimeOffset now = DateTimeOffset.Now;
        log.AddTeacher("Còn 5 phút", "Cô Lan", now, "m-1");
        log.AddOwn("Dạ em hiểu", now.AddMinutes(-10), "m-1"); // clock skew must not reorder
        log.AddTeacher("Nộp bài", "Cô Lan", now.AddMinutes(-20), "m-2");
        IReadOnlyList<ChatEntry> e = log.Entries;
        Assert.Equal(new[] { "Còn 5 phút", "Dạ em hiểu", "Nộp bài" }, e.Select(x => x.Text));
        Assert.Equal(new[] { ChatSender.Teacher, ChatSender.Me, ChatSender.Teacher }, e.Select(x => x.Sender));
        Assert.True(e[0].Seq < e[1].Seq && e[1].Seq < e[2].Seq);
        Assert.Equal("m-1", e[1].ReplyTo);
        Assert.Equal(ChatLog.MeLabel, e[1].From);
    }

    [Fact]
    public void ChatLog_DuplicateMessageId_KeptOnce()
    {
        var log = new ChatLog();
        log.AddTeacher("A", "T", DateTimeOffset.Now, "m-1");
        log.AddTeacher("A", "T", DateTimeOffset.Now, "m-1");
        log.AddTeacher("B", "T", DateTimeOffset.Now, null);
        log.AddTeacher("B", "T", DateTimeOffset.Now, null); // no id: cannot be deduplicated
        Assert.Equal(3, log.Count);
    }

    [Fact]
    public void ChatLog_RaisesChanged()
    {
        var log = new ChatLog();
        int n = 0;
        log.Changed += () => n++;
        log.AddTeacher("A", "T", DateTimeOffset.Now, "m-1");
        log.AddOwn("B", DateTimeOffset.Now, null);
        Assert.Equal(2, n);
    }

    [Fact]
    public void ChatLog_CappedAtMax_DropsOldest()
    {
        var log = new ChatLog();
        for (int i = 0; i < ChatLog.MaxEntries + 5; i++)
        {
            log.AddOwn($"#{i}", DateTimeOffset.Now, null);
        }

        Assert.Equal(ChatLog.MaxEntries, log.Count);
        Assert.Equal("#5", log.Entries[0].Text);
        Assert.Equal($"#{ChatLog.MaxEntries + 4}", log.Entries[^1].Text);
    }

    [Fact]
    public void ChatLog_ReplySnippet()
    {
        var log = new ChatLog();
        log.AddTeacher("Các em\nnộp bài trước 10 giờ nhé, ai chưa xong thì báo thầy", "T", DateTimeOffset.Now, "m-9");
        Assert.Equal("Các em nộp bài…", log.ReplySnippet("m-9", 15));
        Assert.Equal(string.Empty, log.ReplySnippet("m-unknown"));
        Assert.Equal(string.Empty, log.ReplySnippet(null));
    }

    // ---- tray rules ----

    [Fact]
    public void Tray_Disconnected_VisibleButDisabled()
    {
        ChatTrayState s = ChatTrayRules.Compute(connected: false, inExam: false, handRaised: false, Lab);
        Assert.True(s.Visible);
        Assert.False(s.Enabled);
        Assert.Equal("✋ Giơ tay", s.HandText);
        Assert.Equal("Nhắn giảng viên…", s.ChatItemText);
    }

    [Fact]
    public void Tray_Connected_Enabled_TextFollowsHand()
    {
        Assert.Equal(new ChatTrayState(true, true, ChatTrayRules.RaiseText, "Nhắn giảng viên…"),
            ChatTrayRules.Compute(true, false, false, Lab));
        Assert.Equal(new ChatTrayState(true, true, ChatTrayRules.LowerText, "Nhắn giảng viên…"),
            ChatTrayRules.Compute(true, false, true, Lab));
    }

    [Theory]
    [InlineData(true)]
    [InlineData(false)]
    public void Tray_KioskExam_HiddenAndDisabled(bool connected)
    {
        ChatTrayState s = ChatTrayRules.Compute(connected, inExam: true, handRaised: true, Lab);
        Assert.False(s.Visible);
        Assert.False(s.Enabled);
    }

    [Fact]
    public void Tray_UsesTerms()
        => Assert.Equal("Nhắn người quản lý…", ChatTrayRules.Compute(true, false, false, AgentTerms.General).ChatItemText);
}
