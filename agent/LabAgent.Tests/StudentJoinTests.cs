using System.Text;
using System.Text.Json;
using LabAgent.Core;
using LabAgent.Net;
using Xunit;

namespace LabAgent.Tests;

/// <summary>v1.8 class roster + room code + waiting room (docs/01 §3 0x0080–0x0082): pure logic only, no Form.</summary>
[Collection("AgentTerms")] // texts read AgentTerms.Current (TermsTests changes it)
public class StudentJoinTests : IDisposable
{
    private static readonly StudentSessionInfo Lab = new(12, "Thực hành Lab 302 – 22/11", "DACS4 – Nhóm 1", "Giảng viên Thực hành");
    private static readonly StudentIdentity An = new("2251220001", "Nguyễn Văn An");
    private static readonly JoinUiContext Idle = new(false, false, null, null);

    public StudentJoinTests() => AgentTerms.ResetForTests();

    public void Dispose() => AgentTerms.ResetForTests();

    private static StudentStatus? Parse(string json)
    {
        StudentStatusPayload? p = ProtocolJson.TryParse<StudentStatusPayload>(Encoding.UTF8.GetBytes(json), "STUDENT_STATUS");
        return p == null ? null : StudentStatus.FromPayload(p);
    }

    private static Dictionary<string, string?> Props(StudentJoinRequest r)
    {
        using JsonDocument doc = JsonDocument.Parse(ProtocolJson.Serialize(r));
        return doc.RootElement.EnumerateObject().ToDictionary(p => p.Name, p => p.Value.GetString());
    }

    // ---------------- Opcodes ----------------

    [Fact]
    public void Opcodes_MatchRegistry()
    {
        Assert.Equal(0x0080, Opcodes.StudentJoin);
        Assert.Equal(0x0081, Opcodes.StudentStatus);
        Assert.Equal(0x0082, Opcodes.StudentLeave);
        Assert.Equal("STUDENT_JOIN", Opcodes.Name(Opcodes.StudentJoin));
        Assert.Equal("STUDENT_STATUS", Opcodes.Name(Opcodes.StudentStatus));
        Assert.Equal("STUDENT_LEAVE", Opcodes.Name(Opcodes.StudentLeave));
    }

    // ---------------- STUDENT_JOIN serialization ----------------

    [Fact]
    public void Join_Pin_WritesOnlyPinFields()
    {
        var p = Props(StudentJoinRequest.ForPin("2251220001", "482913"));
        Assert.Equal(new Dictionary<string, string?> { ["mode"] = "PIN", ["studentCode"] = "2251220001", ["pin"] = "482913" }, p);
    }

    [Fact]
    public void Join_Activate_WritesOnlyActivateFields()
    {
        var p = Props(StudentJoinRequest.ForActivate("2251220001", "ABCD-EFGH", "482913"));
        Assert.Equal(new Dictionary<string, string?>
        {
            ["mode"] = "ACTIVATE", ["studentCode"] = "2251220001", ["activationCode"] = "ABCD-EFGH", ["pin"] = "482913",
        }, p);
    }

    [Fact]
    public void Join_Code_WritesOnlyCodeFields_AndKeepsVietnameseUnescaped()
    {
        StudentJoinRequest r = StudentJoinRequest.ForCode("K7M-2QX", "2251220001", "Nguyễn Văn An");
        Assert.Equal(new Dictionary<string, string?>
        {
            ["mode"] = "CODE", ["roomCode"] = "K7M-2QX", ["studentCode"] = "2251220001", ["fullName"] = "Nguyễn Văn An",
        }, Props(r));
        Assert.Contains("Nguyễn Văn An", Encoding.UTF8.GetString(ProtocolJson.Serialize(r)));
    }

    [Fact]
    public void Join_ToString_NeverContainsThePin()
        => Assert.DoesNotContain("482913", StudentJoinRequest.ForPin("SV1", "482913").ToString());

    // ---------------- STUDENT_STATUS parsing ----------------

    [Fact]
    public void Status_SpecExample_Parses()
    {
        StudentStatus? s = Parse("""
            { "state": "ADMITTED",
              "session": { "id": 12, "title": "Thực hành Lab 302 – 22/11", "className": "DACS4 – Nhóm 1", "teacher": "Giảng viên Thực hành" },
              "student": { "code": "2251220001", "name": "Nguyễn Văn An" },
              "error": null, "retryAfterSeconds": 0 }
            """);
        Assert.Equal(new StudentStatus(StudentState.Admitted, Lab, An), s);
    }

    [Fact]
    public void Status_NullSessionAndStudent()
    {
        StudentStatus s = Parse("""{"state":"NONE","session":null,"student":null,"error":null,"retryAfterSeconds":0}""")!;
        Assert.Equal(StudentStatus.NoSession, s);
        Assert.False(s.HasSession);
    }

    [Fact]
    public void Status_NullClassAndTeacher()
    {
        StudentStatus s = Parse("""{"state":"NONE","session":{"id":3,"title":"Buổi 3","className":null,"teacher":null}}""")!;
        Assert.Equal(new StudentSessionInfo(3, "Buổi 3", null, null), s.Session);
    }

    [Theory]
    [InlineData("\"WEIRD\"", StudentState.None)]
    [InlineData("null", StudentState.None)]
    [InlineData("\"\"", StudentState.None)]
    [InlineData("\"pending\"", StudentState.Pending)]
    [InlineData("\" Admitted \"", StudentState.Admitted)]
    [InlineData("\"REJECTED\"", StudentState.Rejected)]
    public void Status_State_UnknownIsNone(string json, StudentState expected)
        => Assert.Equal(expected, Parse($"{{\"state\":{json},\"session\":{{\"id\":1,\"title\":\"x\"}}}}")!.State);

    [Fact]
    public void Status_MissingState_IsNone_AndStudentDropped()
    {
        StudentStatus s = Parse("""{"session":{"id":1,"title":"x"},"student":{"code":"SV1","name":"A"}}""")!;
        Assert.Equal(StudentState.None, s.State);
        Assert.Null(s.Student);
    }

    [Fact]
    public void Status_StudentWithoutCode_IsDropped()
        => Assert.Null(Parse("""{"state":"PENDING","session":{"id":1,"title":"x"},"student":{"code":"  ","name":"A"}}""")!.Student);

    [Theory]
    [InlineData("0", 0)]
    [InlineData("-5", 0)]
    [InlineData("30", 30)]
    [InlineData("29.2", 30)]
    [InlineData("\"45\"", 45)]
    [InlineData("100000", 3600)]
    [InlineData("null", 0)]
    public void Status_RetryAfter_IsClamped(string json, int expected)
        => Assert.Equal(expected, Parse($"{{\"state\":\"NONE\",\"error\":\"Thử lại sau\",\"retryAfterSeconds\":{json}}}")!.RetryAfterSeconds);

    [Fact]
    public void Status_Error_IsKept_BlankIsNull()
    {
        Assert.Equal("Mã hoặc PIN không đúng", Parse("""{"state":"NONE","error":"Mã hoặc PIN không đúng"}""")!.Error);
        Assert.Null(Parse("""{"state":"NONE","error":"   "}""")!.Error);
    }

    [Fact]
    public void Status_Texts_AreCleanedAndCut()
    {
        string json = "{\"state\":\"NONE\",\"session\":{\"id\":1,\"title\":\"A\\u0007\\n  B\",\"teacher\":\"" + new string('x', 300) + "\"}}";
        StudentStatus s = Parse(json)!;
        Assert.Equal("A B", s.Session!.Title);
        Assert.Equal(StudentStatus.MaxNameLength, s.Session.Teacher!.Length);
    }

    [Theory]
    [InlineData("")]
    [InlineData("{bad")]
    [InlineData("null")]
    [InlineData("[1]")]
    [InlineData("{\"state\":5}")]
    public void Status_MalformedOrEmpty_IsIgnored(string json) => Assert.Null(Parse(json));

    // ---------------- StudentPresence ----------------

    [Fact]
    public void Presence_UpdateReturnsPrevious_ResetGoesBackToNoSession()
    {
        var presence = new StudentPresence();
        Assert.Equal(StudentStatus.NoSession, presence.Current);
        Assert.Null(presence.Admitted);

        var pending = new StudentStatus(StudentState.Pending, Lab, An);
        Assert.Equal(StudentStatus.NoSession, presence.Update(pending));
        Assert.Null(presence.Admitted);

        var admitted = pending with { State = StudentState.Admitted };
        Assert.Equal(pending, presence.Update(admitted));
        Assert.Equal(An, presence.Admitted);

        Assert.Equal(admitted, presence.Reset());
        Assert.Equal(StudentStatus.NoSession, presence.Current);
        Assert.Null(presence.Admitted);
    }

    // ---------------- Auto-open / close / balloons ----------------

    private static readonly StudentStatus OpenSession = new(StudentState.None, Lab, null);

    [Fact]
    public void Decide_SessionStarted_OpensWindow()
    {
        JoinUiDecision d = StudentJoinPolicy.Decide(StudentStatus.NoSession, OpenSession, Idle);
        Assert.Equal(new JoinUiDecision(true, false, false, false), d);
    }

    [Fact]
    public void Decide_NotWhileLockKioskOrLecture()
        => Assert.False(StudentJoinPolicy.Decide(StudentStatus.NoSession, OpenSession, Idle with { BlockingUiActive = true }).OpenWindow);

    [Fact]
    public void Decide_NotWhenAlreadyOpen()
        => Assert.False(StudentJoinPolicy.Decide(StudentStatus.NoSession, OpenSession, Idle with { WindowOpen = true }).OpenWindow);

    [Fact]
    public void Decide_DismissedSession_NotReopened_ButANewSessionIs()
    {
        JoinUiContext dismissed = Idle with { DismissedSessionId = 12 };
        Assert.False(StudentJoinPolicy.Decide(StudentStatus.NoSession, OpenSession, dismissed).OpenWindow);

        StudentStatus next = OpenSession with { Session = Lab with { Id = 13 } };
        Assert.True(StudentJoinPolicy.Decide(OpenSession, next, dismissed).OpenWindow);
    }

    [Theory]
    [InlineData(StudentState.Pending)]
    [InlineData(StudentState.Admitted)]
    [InlineData(StudentState.Rejected)]
    public void Decide_OnlyStateNoneAutoOpens(StudentState state)
        => Assert.False(StudentJoinPolicy.Decide(StudentStatus.NoSession, new StudentStatus(state, Lab, An), Idle).OpenWindow);

    [Fact]
    public void Decide_SessionEnded_ClosesWindow()
    {
        JoinUiDecision d = StudentJoinPolicy.Decide(OpenSession, StudentStatus.NoSession, Idle with { WindowOpen = true });
        Assert.True(d.CloseWindow);
        Assert.False(d.OpenWindow);
    }

    [Fact]
    public void Decide_Admitted_ClosesAndGreetsOnce()
    {
        var pending = new StudentStatus(StudentState.Pending, Lab, An);
        var admitted = pending with { State = StudentState.Admitted };
        JoinUiDecision d = StudentJoinPolicy.Decide(pending, admitted, Idle with { WindowOpen = true });
        Assert.True(d.CloseWindow);
        Assert.True(d.Greet);

        // Reconnect: StateRestorer re-sends ADMITTED after a reset → no second greeting.
        string? key = StudentJoinPolicy.GreetKey(admitted);
        Assert.Equal("12|2251220001", key);
        Assert.False(StudentJoinPolicy.Decide(StudentStatus.NoSession, admitted, Idle with { LastGreetedKey = key }).Greet);
    }

    [Fact]
    public void Decide_Rejected_BalloonOnlyWhenWindowClosed()
    {
        var pending = new StudentStatus(StudentState.Pending, Lab, An);
        var rejected = pending with { State = StudentState.Rejected };
        Assert.True(StudentJoinPolicy.Decide(pending, rejected, Idle).NotifyRejected);
        Assert.False(StudentJoinPolicy.Decide(pending, rejected, Idle with { WindowOpen = true }).NotifyRejected);
        Assert.False(StudentJoinPolicy.Decide(rejected, rejected, Idle).NotifyRejected);
        Assert.False(StudentJoinPolicy.Decide(pending, rejected, Idle).CloseWindow);
    }

    // ---------------- Tray item ----------------

    [Fact]
    public void TrayItem_PerState()
    {
        Assert.Null(StudentJoinPolicy.TrayItem(StudentStatus.NoSession));
        Assert.Equal(new StudentTrayItem("Vào phiên làm việc…", true, StudentTrayAction.Join), StudentJoinPolicy.TrayItem(OpenSession));
        Assert.Equal(StudentTrayAction.Join, StudentJoinPolicy.TrayItem(new StudentStatus(StudentState.Rejected, Lab, An))!.Action);
        Assert.Equal(new StudentTrayItem("Đang chờ duyệt…", false, StudentTrayAction.None),
            StudentJoinPolicy.TrayItem(new StudentStatus(StudentState.Pending, Lab, An)));
        Assert.Equal(new StudentTrayItem("Rời phiên làm việc (2251220001 – Nguyễn Văn An)", true, StudentTrayAction.Leave),
            StudentJoinPolicy.TrayItem(new StudentStatus(StudentState.Admitted, Lab, An)));
    }

    [Fact]
    public void TrayItem_UsesTerms()
    {
        AgentTerms.Apply(new AgentTerms("EDUCATION", "giảng viên", "sinh viên", "buổi học", "ca thi", "mã sinh viên"), persist: false);
        Assert.Equal("Vào buổi học…", StudentJoinPolicy.TrayItem(OpenSession)!.Text);
        Assert.Equal("Vui lòng nhập mã sinh viên.", StudentJoinPolicy.ValidateStudentCode(" "));
    }

    // ---------------- Client-side validation ----------------

    [Theory]
    [InlineData("1234", true)]
    [InlineData("123456", true)]
    [InlineData("12345", true)]
    [InlineData("123", false)]
    [InlineData("1234567", false)]
    [InlineData("12a4", false)]
    [InlineData("12 34", false)]
    [InlineData("١٢٣٤", false)] // non-ASCII digits
    [InlineData("", false)]
    [InlineData(null, false)]
    public void Pin_Is4To6AsciiDigits(string? pin, bool valid) => Assert.Equal(valid, StudentJoinPolicy.IsValidPin(pin));

    [Fact]
    public void NewPin_MustMatch()
    {
        Assert.Null(StudentJoinPolicy.ValidateNewPin("4829", "4829"));
        Assert.Equal("Hai lần nhập mã PIN không khớp.", StudentJoinPolicy.ValidateNewPin("4829", "4828"));
        Assert.Equal("Mã PIN gồm 4–6 chữ số.", StudentJoinPolicy.ValidateNewPin("48", "48"));
        Assert.NotNull(StudentJoinPolicy.ValidateNewPin("", ""));
    }

    [Theory]
    [InlineData("2251220001", true)]
    [InlineData("  22it.123-a_b  ", true)]
    [InlineData("", false)]
    [InlineData("22 IT", false)]
    [InlineData("SV#1", false)]
    [InlineData("123456789012345678901", false)] // 21 chars
    public void StudentCode_Rules(string code, bool valid) => Assert.Equal(valid, StudentJoinPolicy.ValidateStudentCode(code) == null);

    [Fact]
    public void BuildPin_TrimsCode()
    {
        JoinValidation v = StudentJoinPolicy.BuildPin("  2251220001 ", "482913");
        Assert.True(v.IsValid);
        Assert.Equal(StudentJoinRequest.ForPin("2251220001", "482913"), v.Request);
        Assert.Equal(JoinField.Pin, StudentJoinPolicy.BuildPin("SV1", "12").Field);
        Assert.Equal(JoinField.StudentCode, StudentJoinPolicy.BuildPin("", "1234").Field);
    }

    [Fact]
    public void BuildActivate_ValidatesEveryField()
    {
        Assert.Equal(StudentJoinRequest.ForActivate("SV1", "ABCD-EFGH", "4829"),
            StudentJoinPolicy.BuildActivate("SV1", " abcd-efgh ", "4829", "4829").Request);
        Assert.Equal(JoinField.ActivationCode, StudentJoinPolicy.BuildActivate("SV1", " - ", "4829", "4829").Field);
        Assert.Equal(JoinField.ActivationCode, StudentJoinPolicy.BuildActivate("SV1", "AB*CD", "4829", "4829").Field);
        Assert.Equal(JoinField.Pin, StudentJoinPolicy.BuildActivate("SV1", "ABCD", "48", "48").Field);
        Assert.Equal(JoinField.PinConfirm, StudentJoinPolicy.BuildActivate("SV1", "ABCD", "4829", "4820").Field);
    }

    [Fact]
    public void BuildCode_ValidatesRoomCodeAndName()
    {
        Assert.Equal(StudentJoinRequest.ForCode("K7M-2QX", "SV1", "Nguyễn Văn An"),
            StudentJoinPolicy.BuildCode("k7m-2qx", "SV1", "  Nguyễn   Văn An ").Request);
        Assert.Equal(JoinField.RoomCode, StudentJoinPolicy.BuildCode("", "SV1", "An Nguyễn").Field);
        Assert.Equal(JoinField.FullName, StudentJoinPolicy.BuildCode("K7M2QX", "SV1", "A").Field);
        Assert.Equal(JoinField.FullName, StudentJoinPolicy.BuildCode("K7M2QX", "SV1", new string('a', 101)).Field);
    }

    // ---------------- Exam Kiosk prefill ----------------

    [Fact]
    public void KioskPrefill_OnlyWhenAdmitted()
    {
        Assert.Equal(An, StudentStatus.KioskPrefill(new StudentStatus(StudentState.Admitted, Lab, An)));
        Assert.Null(StudentStatus.KioskPrefill(new StudentStatus(StudentState.Pending, Lab, An)));
        Assert.Null(StudentStatus.KioskPrefill(new StudentStatus(StudentState.Rejected, Lab, An)));
        Assert.Null(StudentStatus.KioskPrefill(StudentStatus.NoSession));
        Assert.Null(StudentStatus.KioskPrefill(null));
    }

    [Fact]
    public void KioskPrefill_NormalisesLikeTheKiosk_AndFallsBackToManualWhenInvalid()
    {
        Assert.Equal(new StudentIdentity("22IT123", "Trần Thị B"),
            StudentStatus.KioskPrefill(new StudentStatus(StudentState.Admitted, Lab, new StudentIdentity("22it123", "Trần  Thị B"))));
        Assert.Null(StudentStatus.KioskPrefill(new StudentStatus(StudentState.Admitted, Lab, new StudentIdentity("22IT123", ""))));
    }
}
