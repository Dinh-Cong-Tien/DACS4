using System.Text;
using LabAgent.Core;
using LabAgent.Net;
using LabAgent.Remote;

namespace LabAgent.Tests;

/// <summary>v1.7 "Môi trường sử dụng": display words from HANDSHAKE_RESP.terms / SET_TERMS.</summary>
[Collection("AgentTerms")] // shared static state
public class TermsTests : IDisposable
{
    private static readonly AgentTerms Education = new("EDUCATION", "giảng viên", "sinh viên", "buổi học", "ca thi", "mã sinh viên");

    public void Dispose() => AgentTerms.ResetForTests();

    [Fact]
    public void Default_IsGeneral()
    {
        AgentTerms.ResetForTests();
        Assert.Equal("người quản lý", AgentTerms.Current.Manager);
        Assert.Equal("Người quản lý", TeacherMessage.DefaultFrom);
    }

    [Fact]
    public void Apply_Education_ChangesAgentTexts()
    {
        Assert.True(AgentTerms.Apply(Education, persist: false));
        Assert.Equal("Giảng viên đang xem và điều khiển màn hình", RemoteIndicatorState.NormalText);
        Assert.Equal("Thông báo từ giảng viên", new TeacherMessage("x", "y", 10).Title);
        Assert.Equal("Mã sinh viên", AgentTerms.Current.UserCodeCap);
        Assert.Contains("giảng viên sẽ được báo", FailSafeJournal.BalloonText(["LOCKED"]));
        Assert.False(AgentTerms.Apply(Education, persist: false)); // unchanged → no event
    }

    [Fact]
    public void Validate_RejectsBadSets_AndLowercasesFirstLetter()
    {
        Assert.Null(AgentTerms.Validate(null));
        Assert.Null(AgentTerms.Validate(Education with { User = "" }));
        Assert.Null(AgentTerms.Validate(Education with { Exam = new string('x', 41) }));
        Assert.Null(AgentTerms.Validate(Education with { Manager = "a\nb" }));
        AgentTerms ok = AgentTerms.Validate(new AgentTerms("CUSTOM", "Kỹ thuật viên", "Học viên", "Lớp", "Bài sát hạch", "mã HV"))!;
        Assert.Equal("kỹ thuật viên", ok.Manager);
        Assert.Equal("mã HV", ok.UserCode);
        Assert.False(AgentTerms.Apply(Education with { Session = " " }, persist: false));
    }

    [Fact]
    public void HandshakeResponse_ParsesTerms()
    {
        HandshakeResponse r = ProtocolJson.Parse<HandshakeResponse>(Encoding.UTF8.GetBytes(
            "{\"accepted\":true,\"computerId\":5,\"heartbeatIntervalMs\":3000,\"terms\":{\"preset\":\"ENTERPRISE\",\"manager\":\"quản lý\",\"user\":\"nhân viên\",\"session\":\"ca làm việc\",\"exam\":\"bài kiểm tra\",\"userCode\":\"mã nhân viên\"}}"))!;
        Assert.Equal("nhân viên", r.Terms!.User);
        HandshakeResponse old = ProtocolJson.Parse<HandshakeResponse>("{\"accepted\":true}"u8.ToArray())!;
        Assert.Null(old.Terms);
    }
}
