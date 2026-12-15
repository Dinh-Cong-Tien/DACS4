using System.Text;
using System.Text.Json;
using LabAgent.Focus;
using LabAgent.Net;
using Xunit;

namespace LabAgent.Tests;

/// <summary>
/// Focus mode (docs/04 §13, APP_POLICY 0x0060 / APP_BLOCKED 0x0061). Only fakes: no real process is listed or killed.
/// </summary>
[Collection("AgentTerms")] // BalloonText reads AgentTerms.Current
public class FocusModeTests
{
    private const int OwnPid = 4242;
    private const int Session = 1;

    private static byte[] Json(string s) => Encoding.UTF8.GetBytes(s);

    private static AppPolicy Black(params string[] names) => new(AppPolicyMode.Blacklist, names, "Tập trung nhé");

    private static AppPolicy White(params string[] names) => new(AppPolicyMode.Whitelist, names, null);

    // =====================================================================
    // Parsing
    // =====================================================================

    [Fact]
    public void Parse_Blacklist()
    {
        AppPolicy? p = AppPolicy.Parse(Json("{\"mode\":\"BLACKLIST\",\"processes\":[\"zalo.exe\",\"discord.exe\"],\"message\":\"Không chat\"}"));
        Assert.NotNull(p);
        Assert.Equal(AppPolicyMode.Blacklist, p!.Mode);
        Assert.Equal(2, p.Processes.Count);
        Assert.Contains("zalo.exe", p.Processes);
        Assert.Equal("Không chat", p.Message);
    }

    [Fact]
    public void Parse_TrimsLowercasesAndDeduplicates()
    {
        AppPolicy p = AppPolicy.Parse(Json("{\"mode\":\"whitelist\",\"processes\":[\"  Code.EXE \",\"code.exe\",\"Idea64.exe\"]}"))!;
        Assert.Equal(AppPolicyMode.Whitelist, p.Mode);
        Assert.Equal(2, p.Processes.Count);
        Assert.Contains("code.exe", p.Processes);
        Assert.Contains("idea64.exe", p.Processes);
        Assert.Null(p.Message);
    }

    [Theory]
    [InlineData("zalo")]                       // no .exe
    [InlineData("c:\\\\apps\\\\zalo.exe")]     // path
    [InlineData("*.exe")]                      // wildcard
    [InlineData("")]
    [InlineData("   ")]
    [InlineData(".exe")]
    [InlineData("zalo.exe.bak")]
    [InlineData("zálo.exe")]                   // non-ASCII
    [InlineData("a+b")]                        // no .exe even though '+' is allowed
    public void Parse_FiltersBadNames(string bad)
    {
        AppPolicy p = AppPolicy.Parse(Json($"{{\"mode\":\"BLACKLIST\",\"processes\":[\"{bad}\",\"game.exe\"]}}"))!;
        Assert.Equal(AppPolicyMode.Blacklist, p.Mode);
        Assert.Equal(new[] { "game.exe" }, p.Processes.ToArray());
    }

    [Fact]
    public void Parse_AcceptsPlusInName_NotepadPlusPlus()
    {
        var p = AppPolicy.Parse(System.Text.Encoding.UTF8.GetBytes("{\"mode\":\"WHITELIST\",\"processes\":[\"Notepad++.exe\"]}"));
        Assert.NotNull(p);
        Assert.Contains("notepad++.exe", p!.Processes);
    }

    [Fact]
    public void Parse_FiltersTooLongAndNonStringEntries()
    {
        string longName = new string('a', 61) + ".exe";
        string ok60 = new string('b', 60) + ".exe";
        AppPolicy p = AppPolicy.Parse(Json($"{{\"mode\":\"BLACKLIST\",\"processes\":[\"{longName}\",\"{ok60}\",42,null,{{}},[\"x.exe\"]]}}"))!;
        Assert.Equal(new[] { ok60 }, p.Processes.ToArray());
    }

    [Fact]
    public void Parse_CapsAt200()
    {
        string list = string.Join(",", Enumerable.Range(0, 250).Select(i => $"\"app{i}.exe\""));
        AppPolicy p = AppPolicy.Parse(Json($"{{\"mode\":\"BLACKLIST\",\"processes\":[{list}]}}"))!;
        Assert.Equal(AppPolicy.MaxProcesses, p.Processes.Count);
        Assert.Contains("app0.exe", p.Processes);
        Assert.DoesNotContain("app249.exe", p.Processes);
    }

    [Theory]
    [InlineData("")]
    [InlineData("{not json")]
    [InlineData("[]")]
    [InlineData("\"OFF\"")]
    [InlineData("{}")]
    [InlineData("{\"mode\":\"KIOSK\",\"processes\":[\"a.exe\"]}")]
    [InlineData("{\"mode\":1}")]
    [InlineData("{\"mode\":null}")]
    public void Parse_UnusablePayload_ReturnsNull(string payload)
        => Assert.Null(AppPolicy.Parse(Json(payload)));

    [Fact]
    public void Parse_Off()
    {
        AppPolicy p = AppPolicy.Parse(Json("{\"mode\":\"OFF\"}"))!;
        Assert.Equal(AppPolicyMode.Off, p.Mode);
        Assert.Empty(p.Processes);
    }

    [Theory]
    [InlineData("WHITELIST", "[]")]
    [InlineData("WHITELIST", "[\"bad\"]")]
    [InlineData("BLACKLIST", "[]")]
    [InlineData("WHITELIST", "\"chrome.exe\"")] // not an array
    public void Parse_NoValidName_BecomesOff(string mode, string processes)
    {
        AppPolicy p = AppPolicy.Parse(Json($"{{\"mode\":\"{mode}\",\"processes\":{processes}}}"))!;
        Assert.Equal(AppPolicyMode.Off, p.Mode); // an empty whitelist must never close every window
    }

    [Fact]
    public void Message_CleanedAndTruncated()
    {
        Assert.Null(AppPolicy.CleanMessage("   "));
        Assert.Equal("a b c", AppPolicy.CleanMessage(" a\nb\u0007\tc "));
        Assert.Equal(200, AppPolicy.CleanMessage(new string('x', 500))!.Length);
        string withEmoji = new string('x', 199) + "😀";
        Assert.Equal(199, AppPolicy.CleanMessage(withEmoji)!.Length); // never splits a surrogate pair
    }

    // =====================================================================
    // Pure decision
    // =====================================================================

    [Theory]
    [InlineData("zalo.exe", true)]
    [InlineData("Zalo.EXE", true)]
    [InlineData("zalo", true)]
    [InlineData("code.exe", false)]
    public void Decide_Blacklist(string name, bool expected)
    {
        Assert.Equal(expected, AppPolicyEnforcer.Decide(Black("zalo.exe"), name, false, 100, OwnPid, "LabAgent"));
        Assert.Equal(expected, AppPolicyEnforcer.Decide(Black("zalo.exe"), name, true, 100, OwnPid, "LabAgent"));
    }

    [Theory]
    [InlineData("game.exe", true, true)]    // windowed, not allowed → kill
    [InlineData("game.exe", false, false)]  // no window → untouched
    [InlineData("code.exe", true, false)]   // allowed
    [InlineData("CODE.exe", true, false)]   // case-insensitive
    public void Decide_Whitelist(string name, bool visible, bool expected)
        => Assert.Equal(expected, AppPolicyEnforcer.Decide(White("code.exe"), name, visible, 100, OwnPid, "LabAgent"));

    [Theory]
    [InlineData("explorer.exe")]
    [InlineData("Explorer.EXE")]
    [InlineData("svchost.exe")]
    [InlineData("csrss.exe")]
    [InlineData("winlogon.exe")]
    [InlineData("dwm.exe")]
    [InlineData("sihost.exe")]
    [InlineData("ctfmon.exe")]
    [InlineData("conhost.exe")]
    [InlineData("taskhostw.exe")]
    [InlineData("SearchHost.exe")]
    [InlineData("StartMenuExperienceHost.exe")]
    [InlineData("ShellExperienceHost.exe")]
    [InlineData("TextInputHost.exe")]
    [InlineData("ApplicationFrameHost.exe")]
    [InlineData("SecurityHealthSystray.exe")]
    [InlineData("dllhost.exe")]
    [InlineData("LockApp.exe")]
    [InlineData("LogonUI.exe")]
    [InlineData("userinit.exe")]
    [InlineData("RuntimeBroker.exe")]
    [InlineData("labagent.exe")]
    public void Decide_ProtectedNeverKilled_EvenIfListed(string name)
    {
        string lower = name.ToLowerInvariant();
        Assert.False(AppPolicyEnforcer.Decide(Black(lower), name, true, 100, OwnPid, "LabAgent"));
        Assert.False(AppPolicyEnforcer.Decide(White("code.exe"), name, true, 100, OwnPid, "LabAgent"));
    }

    [Fact]
    public void Decide_OwnPidAndOwnNameAndSystemPidsProtected()
    {
        AppPolicy black = Black("renamed-agent.exe", "game.exe");
        Assert.False(AppPolicyEnforcer.Decide(black, "game.exe", true, OwnPid, OwnPid, "renamed-agent"));
        Assert.False(AppPolicyEnforcer.Decide(black, "renamed-agent.exe", true, 9999, OwnPid, "renamed-agent"));
        Assert.False(AppPolicyEnforcer.Decide(White("code.exe"), "Renamed-Agent", true, 9999, OwnPid, "renamed-agent.exe"));
        Assert.False(AppPolicyEnforcer.Decide(black, "game.exe", true, 4, OwnPid, "renamed-agent"));
        Assert.False(AppPolicyEnforcer.Decide(black, "game.exe", true, 0, OwnPid, "renamed-agent"));
        Assert.True(AppPolicyEnforcer.Decide(black, "game.exe", true, 5, OwnPid, "renamed-agent"));
    }

    [Fact]
    public void Decide_OffNeverKills()
    {
        Assert.False(AppPolicyEnforcer.Decide(AppPolicy.Off, "game.exe", true, 100, OwnPid, "LabAgent"));
        Assert.False(AppPolicyEnforcer.Decide(Black("game.exe"), "", true, 100, OwnPid, "LabAgent"));
    }

    [Fact]
    public void ShouldKill_UsesCurrentStateAndSuspension()
    {
        var h = new Harness();
        Assert.False(h.Enforcer.ShouldKill("zalo.exe", false, 100)); // OFF initially
        h.Enforcer.Apply(Black("zalo.exe"));
        Assert.True(h.Enforcer.ShouldKill("zalo.exe", false, 100));
        h.Enforcer.Suspend("test");
        Assert.False(h.Enforcer.ShouldKill("zalo.exe", false, 100));
        h.Enforcer.Apply(Black("zalo.exe"));
        Assert.True(h.Enforcer.ShouldKill("zalo.exe", false, 100));
    }

    [Fact]
    public void BalloonText_IncludesNameAndMessage_Bounded()
    {
        LabAgent.Core.AgentTerms.ResetForTests();
        Assert.Equal("Ứng dụng zalo.exe bị chặn trong phiên làm việc.", AppPolicyEnforcer.BalloonText("zalo.exe", null));
        Assert.Equal("Ứng dụng zalo.exe bị chặn trong phiên làm việc.\nTập trung", AppPolicyEnforcer.BalloonText("zalo.exe", "Tập trung"));
        Assert.True(AppPolicyEnforcer.BalloonText("zalo.exe", new string('x', 200) + new string('y', 200)).Length <= AppPolicyEnforcer.MaxBalloonLength);
    }

    // =====================================================================
    // Scan (fake platform + fake clocks)
    // =====================================================================

    [Fact]
    public void Scan_Blacklist_KillsOnlyOwnSession_AndReports()
    {
        var h = new Harness();
        h.Platform.Add(100, "zalo.exe", Session);
        h.Platform.Add(101, "zalo.exe", 0);        // service session
        h.Platform.Add(102, "zalo.exe", 2);        // another user
        h.Platform.Add(103, "code.exe", Session);
        h.Platform.Windows[100] = "Zalo";
        h.Enforcer.Apply(Black("zalo.exe"));

        Assert.Equal(1, h.Enforcer.Scan());
        Assert.Equal(new[] { 100 }, h.Platform.Killed);
        AppBlockedReport r = Assert.Single(h.Reports);
        Assert.Equal("zalo.exe", r.ProcessName);
        Assert.Equal("Zalo", r.WindowTitle);
        Assert.Equal(AppBlockedReport.Killed, r.Action);
        Assert.Null(r.Error);
        Assert.Equal("2026-11-20T08:15:30", r.Timestamp);
        string balloon = Assert.Single(h.Balloons);
        Assert.Contains("zalo.exe", balloon);
        Assert.Contains("Tập trung nhé", balloon);
    }

    [Fact]
    public void Scan_Whitelist_KillsOnlyWindowedNotAllowed()
    {
        var h = new Harness();
        h.Platform.Add(100, "game.exe", Session);
        h.Platform.Add(101, "helper.exe", Session); // windowless
        h.Platform.Add(102, "code.exe", Session);
        h.Platform.Add(103, "explorer.exe", Session);
        h.Platform.Add(OwnPid, "labagent.exe", Session);
        h.Platform.Windows[100] = "Game";
        h.Platform.Windows[102] = "VS Code";
        h.Platform.Windows[103] = "File Explorer";
        h.Platform.Windows[OwnPid] = "Lock";
        h.Enforcer.Apply(White("code.exe"));

        h.Enforcer.Scan();
        Assert.Equal(new[] { 100 }, h.Platform.Killed);
    }

    [Fact]
    public void Scan_KillFailure_ReportsFailedWithError_NoBalloon()
    {
        var h = new Harness();
        h.Platform.Add(100, "game.exe", Session);
        h.Platform.Outcomes[100] = KillOutcome.Failed("Không đủ quyền (ACCESS_DENIED)");
        h.Enforcer.Apply(Black("game.exe"));

        h.Enforcer.Scan();
        AppBlockedReport r = Assert.Single(h.Reports);
        Assert.Equal(AppBlockedReport.Failed, r.Action);
        Assert.Equal("Không đủ quyền (ACCESS_DENIED)", r.Error);
        Assert.Equal(string.Empty, r.WindowTitle);
        Assert.Empty(h.Balloons);
    }

    [Fact]
    public void Scan_GoneProcess_NotReported()
    {
        var h = new Harness();
        h.Platform.Add(100, "game.exe", Session);
        h.Platform.Outcomes[100] = KillOutcome.Gone;
        h.Enforcer.Apply(Black("game.exe"));

        Assert.Equal(1, h.Enforcer.Scan());
        Assert.Empty(h.Reports);
        Assert.Empty(h.Balloons);
    }

    [Fact]
    public void Scan_RateLimit_OneReportPerNamePer10s_ButKillsEveryPass()
    {
        var h = new Harness();
        h.Platform.Add(100, "game.exe", Session);
        h.Platform.Add(200, "zalo.exe", Session);
        h.Enforcer.Apply(Black("game.exe", "zalo.exe"));

        h.Enforcer.Scan();
        Assert.Equal(2, h.Reports.Count);         // one per name
        Assert.Single(h.Balloons);                 // balloon: 1 per 10 s overall

        h.Now += 2_000;
        h.Enforcer.Scan();
        h.Now += 2_000;
        h.Enforcer.Scan();
        Assert.Equal(6, h.Platform.Killed.Count);  // still killed every pass
        Assert.Equal(2, h.Reports.Count);
        Assert.Single(h.Balloons);

        h.Now += 6_000;                            // 10 s after the first report
        h.Enforcer.Scan();
        Assert.Equal(4, h.Reports.Count);
        Assert.Equal(2, h.Balloons.Count);
    }

    [Fact]
    public void Scan_TitleTruncatedTo200()
    {
        var h = new Harness();
        h.Platform.Add(100, "game.exe", Session);
        h.Platform.Windows[100] = new string('t', 300);
        h.Enforcer.Apply(Black("game.exe"));
        h.Enforcer.Scan();
        Assert.Equal(200, Assert.Single(h.Reports).WindowTitle.Length);
    }

    [Fact]
    public void Off_StopsTimerAndEnforcement()
    {
        var h = new Harness();
        h.Platform.Add(100, "game.exe", Session);
        h.Enforcer.Apply(Black("game.exe"));
        Assert.True(h.Enforcer.TimerRunning);
        Assert.True(h.Enforcer.IsEnforcing);

        h.Enforcer.Apply(AppPolicy.Off);
        Assert.False(h.Enforcer.TimerRunning);
        Assert.False(h.Enforcer.IsEnforcing);
        Assert.Equal(0, h.Enforcer.Scan());
        Assert.Empty(h.Platform.Killed);
    }

    [Fact]
    public void NewPolicy_ReplacesPrevious()
    {
        var h = new Harness();
        h.Platform.Add(100, "game.exe", Session);
        h.Platform.Add(101, "zalo.exe", Session);
        h.Enforcer.Apply(Black("game.exe"));
        h.Enforcer.Apply(Black("zalo.exe"));
        h.Enforcer.Scan();
        Assert.Equal(new[] { 101 }, h.Platform.Killed);
    }

    [Fact]
    public void FailSafe_SilenceOf15s_SuspendsUntilFreshPolicy()
    {
        var h = new Harness();
        h.Platform.Add(100, "game.exe", Session);
        h.Enforcer.Apply(Black("game.exe"));

        h.Now += 14_900; // < 15 s of silence: still enforcing
        h.Enforcer.Scan();
        Assert.Single(h.Platform.Killed);

        h.Now += 100;    // exactly 15 s
        Assert.Equal(0, h.Enforcer.Scan());
        Assert.True(h.Enforcer.Suspended);
        Assert.False(h.Enforcer.TimerRunning);
        Assert.Equal(AppPolicyMode.Blacklist, h.Enforcer.Policy.Mode); // policy kept

        h.LastPacket = h.Now; // reconnected: packets again, but no APP_POLICY yet
        Assert.Equal(0, h.Enforcer.Scan());
        Assert.Single(h.Platform.Killed);

        h.Enforcer.Apply(Black("game.exe")); // fresh APP_POLICY
        Assert.False(h.Enforcer.Suspended);
        h.Enforcer.Scan();
        Assert.Equal(2, h.Platform.Killed.Count);
    }

    [Fact]
    public void WatchdogFailSafe_Suspends()
    {
        var h = new Harness();
        h.Platform.Add(100, "game.exe", Session);
        h.Enforcer.Apply(Black("game.exe"));
        h.Enforcer.Suspend("fail-safe");
        Assert.Equal(0, h.Enforcer.Scan());
        Assert.Empty(h.Platform.Killed);
        Assert.False(h.Enforcer.TimerRunning);
    }

    [Fact]
    public void NewConnection_SuspendsOldPolicy_UntilServerResends()
    {
        var h = new Harness();
        h.Platform.Add(100, "game.exe", Session);
        h.Enforcer.Apply(Black("game.exe"));
        h.Enforcer.OnNewConnection(); // teacher may have turned focus OFF while we were away: nothing is re-sent then
        Assert.Equal(0, h.Enforcer.Scan());
        Assert.Empty(h.Platform.Killed);

        h.Enforcer.Apply(Black("game.exe")); // StateRestorer re-sends when mode != OFF
        h.Enforcer.Scan();
        Assert.Single(h.Platform.Killed);
    }

    [Fact]
    public void Dispose_StopsEverything()
    {
        var h = new Harness();
        h.Platform.Add(100, "game.exe", Session);
        h.Enforcer.Apply(Black("game.exe"));
        h.Enforcer.Dispose();
        Assert.Equal(0, h.Enforcer.Scan());
        h.Enforcer.Apply(Black("game.exe")); // ignored after dispose
        Assert.Equal(0, h.Enforcer.Scan());
        Assert.Empty(h.Platform.Killed);
    }

    [Fact]
    public void ThrowingPlatformOrSink_NeverEscapesScan()
    {
        var h = new Harness(throwOnReport: true);
        h.Platform.Add(100, "game.exe", Session);
        h.Enforcer.Apply(Black("game.exe"));
        Assert.Equal(1, h.Enforcer.Scan()); // report sink throws: swallowed

        h.Platform.ThrowOnList = true;
        Assert.Equal(0, h.Enforcer.Scan());
    }

    [Fact]
    public void AppBlockedReport_JsonMatchesSpec()
    {
        var r = new AppBlockedReport("zalo.exe", "Zalo", AppBlockedReport.Killed, null, "2026-11-20T08:15:30");
        using JsonDocument doc = JsonDocument.Parse(ProtocolJson.Serialize(r));
        JsonElement root = doc.RootElement;
        Assert.Equal("zalo.exe", root.GetProperty("processName").GetString());
        Assert.Equal("Zalo", root.GetProperty("windowTitle").GetString());
        Assert.Equal("KILLED", root.GetProperty("action").GetString());
        Assert.Equal(JsonValueKind.Null, root.GetProperty("error").ValueKind);
        Assert.Equal("2026-11-20T08:15:30", root.GetProperty("timestamp").GetString());
    }

    [Fact]
    public void Opcodes_MatchDocs01()
    {
        Assert.Equal(0x0060, Opcodes.AppPolicy);
        Assert.Equal(0x0061, Opcodes.AppBlocked);
        Assert.Equal("APP_POLICY", Opcodes.Name(Opcodes.AppPolicy));
        Assert.Equal("APP_BLOCKED", Opcodes.Name(Opcodes.AppBlocked));
    }

    // =====================================================================

    [Fact]
    public void ExamLockdown_v122_SkipsWindowsAndDriverComponents_StillClosesStudentApps()
    {
        var h = new Harness();
        h.Platform.Add(901, "unsecapp.exe", Session, system: true);         // WMI (C:\Windows\System32\wbem)
        h.Platform.Add(902, "rtkauduservice64.exe", Session, system: true); // driver Realtek chạy quyền SYSTEM
        h.Platform.Add(903, "code.exe", Session);
        h.Platform.Add(904, "chrome.exe", Session);
        h.Platform.Outcomes[901] = KillOutcome.Failed("Không đủ quyền (ACCESS_DENIED)");
        h.Enforcer.SetExamLockdown(true);

        h.Enforcer.Scan();

        Assert.Equal(new[] { 903, 904 }, h.Platform.Killed.OrderBy(x => x).ToArray());
        Assert.DoesNotContain(h.Reports, r => r.ProcessName is "unsecapp.exe" or "rtkauduservice64.exe");
    }

    private sealed class Harness
    {
        public readonly FakePlatform Platform = new();
        public readonly List<AppBlockedReport> Reports = new();
        public readonly List<string> Balloons = new();
        public readonly AppPolicyEnforcer Enforcer;
        public long Now = 1_000_000;
        public long LastPacket = 1_000_000;

        public Harness(bool throwOnReport = false)
        {
            Enforcer = new AppPolicyEnforcer(Platform,
                r =>
                {
                    Reports.Add(r);
                    if (throwOnReport)
                    {
                        throw new InvalidOperationException("sink down");
                    }
                },
                Balloons.Add,
                () => LastPacket,
                OwnPid,
                "LabAgent",
                Session,
                nowMs: () => Now,
                localNow: () => new DateTime(2026, 11, 20, 8, 15, 30, 123),
                useTimer: false);
        }
    }

    private sealed class FakePlatform : IProcessPlatform
    {
        private readonly List<ProcessEntry> _processes = new();
        public readonly Dictionary<int, string> Windows = new();
        public readonly Dictionary<int, KillOutcome> Outcomes = new();
        public readonly List<int> Killed = new();
        public bool ThrowOnList;

        public void Add(int pid, string name, int session, bool system = false) => _processes.Add(new ProcessEntry(pid, name, session, system));

        public IReadOnlyList<ProcessEntry> ListProcesses()
            => ThrowOnList ? throw new InvalidOperationException("boom") : _processes.ToArray();

        public IReadOnlyDictionary<int, string> VisibleMainWindows() => new Dictionary<int, string>(Windows);

        public KillOutcome Kill(int pid, string expectedName)
        {
            Killed.Add(pid);
            return Outcomes.TryGetValue(pid, out KillOutcome o) ? o : KillOutcome.Killed;
        }
    }
}
