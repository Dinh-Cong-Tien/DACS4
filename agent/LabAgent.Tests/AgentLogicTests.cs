using System.Globalization;
using System.Text;
using LabAgent.Core;
using LabAgent.Exam;
using LabAgent.Monitoring;
using LabAgent.Net;
using LabAgent.Remote;
using LabAgent.Security;

namespace LabAgent.Tests;

/// <summary>Records UpdateHook() decisions without touching the real WH_KEYBOARD_LL hook.</summary>
internal sealed class FakeHook : IKeyboardHook
{
    public bool Blocking { get; set; }

    public bool IsInstalled { get; private set; }

    public int Installs { get; private set; }

    public void InstallHook()
    {
        Blocking = true;
        IsInstalled = true;
        Installs++;
    }

    public int Reinstalls { get; private set; }

    public void ReinstallHook()
    {
        Blocking = true;
        IsInstalled = true;
        Reinstalls++;
    }

    public void UninstallHook()
    {
        Blocking = false;
        IsInstalled = false;
    }

    public bool FreezeAll { get; set; }

    public bool BlockInjected { get; set; }

    public bool BlockAllKeys { get; set; }
}

public class AgentStateTests
{
    [Fact]
    public void LockToKiosk_HookStaysInstalledAndBlocking()
    {
        // Task 5.2 AC: IsScreenLocked = true → IsScreenLocked = false; IsKioskModeActive = true → UpdateHook()
        var hook = new FakeHook();
        var state = new AgentState(hook) { IsScreenLocked = true };
        state.ApplyState();
        Assert.True(hook.IsInstalled);

        state.IsScreenLocked = false;
        state.IsKioskModeActive = true;
        state.UpdateHook();
        Assert.True(hook.IsInstalled);
        Assert.True(hook.Blocking);
    }

    [Fact]
    public void Normal_RemovesHook()
    {
        var hook = new FakeHook();
        var state = new AgentState(hook) { IsScreenLocked = true };
        state.ApplyState();
        state.IsScreenLocked = false;
        state.ApplyState();
        Assert.False(hook.IsInstalled);
    }

    [Fact]
    public void ReinstallAfterFailSafe_RearmsBlocking()
    {
        var hook = new FakeHook();
        var state = new AgentState(hook) { IsScreenLocked = true };
        state.ApplyState();
        hook.Blocking = false;            // Fail-safe timer thread lowered the flag
        state.ApplyState();               // reconnected and locked again
        Assert.True(hook.Blocking);
    }

    [Fact]
    public void PendingLock_AppliedOnlyWhenKioskCloses()
    {
        var hook = new FakeHook();
        var state = new AgentState(hook) { IsKioskModeActive = true, PendingLock = "Tập trung" };
        state.ApplyState();
        Assert.False(state.IsScreenLocked);
        Assert.Equal("Tập trung", state.PendingLock);

        state.IsKioskModeActive = false;  // Kiosk closed after the result screen
        state.ApplyState();
        Assert.True(state.IsScreenLocked);
        Assert.Equal("Tập trung", state.LockMessage);
        Assert.Null(state.PendingLock);
        Assert.True(hook.IsInstalled);
    }

    [Fact]
    public void FailSafeClear_ClearsLockKioskPendingAndBroadcast()
    {
        var state = new AgentState(new FakeHook())
        {
            IsScreenLocked = true,
            IsKioskModeActive = true,
            PendingLock = "x",
            BroadcastRequested = new BroadcastTarget(System.Net.IPAddress.Parse("239.255.42.99"), 5005),
        };
        state.ClearForFailSafe();
        Assert.False(state.IsScreenLocked);
        Assert.False(state.IsKioskModeActive);
        Assert.Null(state.PendingLock);
        Assert.Null(state.BroadcastRequested);   // StateRestorer re-sends BROADCAST_START after reconnecting
        Assert.True(state.IsNormal);
        Assert.False(state.IsInputLocked);
    }

    [Fact]
    public void RefreshHook_ReinstallsOnlyWhenRequiredAndInstalled()
    {
        var hook = new FakeHook();
        var state = new AgentState(hook) { IsScreenLocked = true };
        state.RefreshHook();                  // not installed yet → ApplyState's job
        Assert.Equal(0, hook.Reinstalls);

        state.ApplyState();
        state.RefreshHook();
        Assert.Equal(1, hook.Reinstalls);
        Assert.True(hook.Blocking);

        state.IsScreenLocked = false;
        state.ApplyState();
        state.RefreshHook();                  // NORMAL: never reinstall
        Assert.Equal(1, hook.Reinstalls);
        Assert.False(hook.IsInstalled);
    }

    [Fact]
    public void ApplyState_CallsFormsBeforeHook()
    {
        var hook = new FakeHook();
        var state = new AgentState(hook) { IsScreenLocked = true };
        bool installedWhenFormsApplied = true;
        state.ApplyForms = () => installedWhenFormsApplied = hook.IsInstalled;
        state.ApplyState();
        Assert.False(installedWhenFormsApplied);
        Assert.True(hook.IsInstalled);
    }
}

public class FailSafeTests
{
    private const long Now = 123_456_789; // monotonic ms (Environment.TickCount64)

    [Theory]
    [InlineData(true, false, 15.0, true)]
    [InlineData(false, true, 15.0, true)]
    [InlineData(true, false, 14.9, false)]
    [InlineData(false, false, 600, false)]  // not locked / not in exam: never acts
    [InlineData(true, true, 3, false)]      // PONG every 3 s keeps it locked
    public void ShouldTrigger(bool locked, bool kiosk, double silenceSeconds, bool expected)
        => Assert.Equal(expected, FailSafeWatchdog.ShouldTrigger(locked, kiosk, Now - (long)(silenceSeconds * 1000), Now));

    [Fact]
    public void NeverConnectedSentinelTriggersWithoutOverflow()
        => Assert.True(FailSafeWatchdog.ShouldTrigger(true, false, AgentClient.NeverMs, Now));
}

public class KeyMapTests
{
    [Theory]
    [InlineData("KeyA", 0x41, false)]
    [InlineData("KeyZ", 0x5A, false)]
    [InlineData("Digit5", 0x35, false)]
    [InlineData("F12", 0x7B, false)]
    [InlineData("ArrowUp", 0x26, true)]
    [InlineData("Delete", 0x2E, true)]
    [InlineData("ShiftRight", 0x10, false)]
    [InlineData("Backquote", 0xC0, false)]
    [InlineData("Enter", 0x0D, false)]
    public void Known(string code, int vk, bool extended)
    {
        KeyCodeMap.VirtualKey? key = KeyCodeMap.Lookup(code);
        Assert.NotNull(key);
        Assert.Equal(vk, key!.Value.Vk);
        Assert.Equal(extended, key.Value.Extended);
    }

    [Theory]
    [InlineData("Unknown")]
    [InlineData("keya")]
    [InlineData("")]
    [InlineData(null)]
    [InlineData("MetaLeft")]
    public void Unknown_IsIgnored(string? code) => Assert.Null(KeyCodeMap.Lookup(code));

    [Theory]
    [InlineData(0.0, 0)]
    [InlineData(1.0, 65535)]
    [InlineData(0.5, 32767)]
    [InlineData(-3.0, 0)]
    [InlineData(7.0, 65535)]
    public void MouseCoordinates_AreClamped(double value, int expected) => Assert.Equal(expected, InputSimulator.ToAbsolute(value));

    [Fact]
    public void MouseCoordinates_NullOrNaN_AreZero()
    {
        Assert.Equal(0, InputSimulator.ToAbsolute(null));
        Assert.Equal(0, InputSimulator.ToAbsolute(double.NaN));
    }
}

public class HookRuleTests
{
    private const int AltFlag = 0x20;

    [Theory]
    [InlineData(0x09, AltFlag, false, true)]   // Alt+Tab
    [InlineData(0x1B, AltFlag, false, true)]   // Alt+Esc
    [InlineData(0x73, AltFlag, false, true)]   // Alt+F4
    [InlineData(0x5B, 0, false, true)]         // LWin
    [InlineData(0x5C, 0, false, true)]         // RWin
    [InlineData(0x1B, 0, true, true)]          // Ctrl+Esc
    [InlineData(0x09, 0, false, false)]        // Tab alone (needed in the exam form)
    [InlineData(0x1B, 0, false, false)]        // Esc alone
    [InlineData(0x73, 0, false, false)]        // F4 alone
    [InlineData(0x41, AltFlag, true, false)]   // other keys
    public void ShouldBlock(int vk, int flags, bool ctrl, bool expected)
        => Assert.Equal(expected, KeyboardHookManager.ShouldBlock(vk, flags, ctrl));
}

public class AntiVmTests
{
    [Theory]
    [InlineData("VMware, Inc.", "VMware Virtual Platform", true)]
    [InlineData("innotek GmbH", "VirtualBox", true)]
    [InlineData("QEMU", "Standard PC", true)]
    [InlineData("Red Hat", "KVM", true)]
    [InlineData("Xen", "HVM domU", true)]
    [InlineData("Parallels Software International Inc.", "Parallels Virtual Platform", true)]
    [InlineData("Microsoft Corporation", "Virtual Machine", true)]       // Hyper-V
    [InlineData("Microsoft Corporation", "Surface Laptop 5", false)]     // real Surface is NOT a VM
    [InlineData("Dell Inc.", "OptiPlex 7090", false)]
    [InlineData(null, null, false)]
    public void Signature(string? manufacturer, string? model, bool expected)
        => Assert.Equal(expected, AntiCheatDetector.IsVmSignature(manufacturer, model));
}

public class CaptureAndProcessTests
{
    [Theory]
    [InlineData(80, 400 * 1024, 75)]  // v1.8.5: > 360 KB → −5
    [InlineData(70, 400 * 1024, 70)]  // min 70 (chữ vẫn đọc được)
    [InlineData(80, 100 * 1024, 85)]  // < 180 KB → +5
    [InlineData(85, 10 * 1024, 85)]   // max 85
    [InlineData(80, 250 * 1024, 80)]
    public void AdaptQuality(int quality, int bytes, int expected) => Assert.Equal(expected, ScreenCapturer.AdaptQuality(quality, bytes));

    [Theory]
    [InlineData("explorer.exe", true)]
    [InlineData("svchost", true)]
    [InlineData("LSASS.EXE", true)]
    [InlineData("chrome.exe", false)]
    [InlineData("notepad", false)]
    public void ProtectedProcesses(string name, bool expected) => Assert.Equal(expected, ProcessManager.IsProtected(99999, name));

    [Fact]
    public void AgentItself_IsProtected() => Assert.True(ProcessManager.IsProtected(Environment.ProcessId, "LabAgent"));
}

public class JsonTests
{
    [Fact]
    public void Metrics_UseDotDecimal_EvenOnVietnameseCulture()
    {
        CultureInfo saved = CultureInfo.CurrentCulture;
        try
        {
            CultureInfo.CurrentCulture = new CultureInfo("vi-VN");
            string json = Encoding.UTF8.GetString(ProtocolJson.Serialize(new MetricsReport(35.2, MetricCollector.Round(58.04), 45.1)));
            Assert.Equal("{\"cpu\":35.2,\"ram\":58,\"disk\":45.1}", json);
        }
        finally
        {
            CultureInfo.CurrentCulture = saved;
        }
    }

    [Fact]
    public void Handshake_HasSpecFieldNames()
    {
        var req = new HandshakeRequest("00:1A:2B:3C:4D:5E", "LAB01-PC05", "T", 1, "1.1.0",
            new HardwareSpecsDto("Windows 11 Pro 64-bit", "Intel Core i5-12400", 16.0, 512.5));
        string json = Encoding.UTF8.GetString(ProtocolJson.Serialize(req));
        foreach (string field in new[] { "\"macAddress\"", "\"computerName\"", "\"secretToken\"", "\"roomId\"", "\"agentVersion\"", "\"specs\"", "\"ramGb\"", "\"diskGb\"" })
        {
            Assert.Contains(field, json);
        }
    }

    [Fact]
    public void HandshakeResponse_Parses()
    {
        HandshakeResponse? ok = ProtocolJson.Parse<HandshakeResponse>(Encoding.UTF8.GetBytes("{\"accepted\":true,\"computerId\":12,\"heartbeatIntervalMs\":3000}"));
        HandshakeResponse? no = ProtocolJson.Parse<HandshakeResponse>(Encoding.UTF8.GetBytes("{\"accepted\":false,\"reason\":\"INVALID_TOKEN\"}"));
        Assert.True(ok!.Accepted);
        Assert.Equal(12, ok.ComputerId);
        Assert.False(no!.Accepted);
        Assert.Equal("INVALID_TOKEN", no.Reason);
    }

    [Fact]
    public void MalformedJson_TryParse_ReturnsNull()
        => Assert.Null(ProtocolJson.TryParse<LockMachinePayload>(Encoding.UTF8.GetBytes("{not json"), "LOCK_MACHINE"));

    [Fact]
    public void EmptyLockPayload_MeansDefaultMessage()
        => Assert.Null(ProtocolJson.TryParse<LockMachinePayload>(Array.Empty<byte>(), "LOCK_MACHINE"));

    [Fact]
    public void MacFormat_UpperCaseColonSeparated()
    {
        var mac = System.Net.NetworkInformation.PhysicalAddress.Parse("001a2b3c4d5e");
        Assert.Equal("00:1A:2B:3C:4D:5E", MacAddressResolver.Format(mac));
        Assert.Equal(string.Empty, MacAddressResolver.Format(System.Net.NetworkInformation.PhysicalAddress.None));
    }
}

public class ExamSessionTests
{
    private static ExamSession NewSession(int remaining = 900)
    {
        // A buggy server sending correctAnswer must not leak it anywhere (members are whitelisted).
        const string json = "{\"examId\":7,\"title\":\"T\",\"durationMinutes\":15,\"remainingSeconds\":" + "900" +
                            ",\"questions\":[{\"id\":1,\"question\":\"Q\",\"options\":[\"A. 21\",\"B. 80\"],\"correctAnswer\":\"B\"}," +
                            "{\"id\":2,\"question\":\"Q2\",\"options\":[\"A\",\"B\"]}]}";
        StartExamPayload p = ExamJson.ParseStartExam(Encoding.UTF8.GetBytes(json))!;
        var session = ExamSession.FromStartExam(p);
        session.UpdateRemaining(remaining);
        return session;
    }

    [Fact]
    public void SubmitOncePerConnection()
    {
        ExamSession s = NewSession();
        Assert.True(s.BeginSubmit(autoSubmitted: false));
        Assert.False(s.BeginSubmit(autoSubmitted: true)); // only once
        Assert.True(s.NeedsSubmitOnThisConnection);
        s.MarkSubmitSent();
        Assert.Equal(SubmitState.WaitingResult, s.State);
        Assert.False(s.NeedsSubmitOnThisConnection);   // START_EXAM/END_EXAM on the same connection: no resend
        s.OnNewConnection();
        Assert.True(s.NeedsSubmitOnThisConnection);    // reconnect: resend once
        s.MarkDone();
        Assert.False(s.NeedsSubmitOnThisConnection);
    }

    [Fact]
    public void AutoSubmitWithoutStudentInfo_UsesUnknownAndMachineName()
    {
        ExamSession s = NewSession();
        s.SelectAnswer(1, "B");
        s.BeginSubmit(autoSubmitted: true);
        SubmitExamPayload p = s.BuildSubmitPayload("LAB01-PC05");
        Assert.Equal("UNKNOWN", p.StudentCode);
        Assert.Equal("LAB01-PC05", p.StudentName);
        Assert.True(p.AutoSubmitted);
        Assert.Equal("B", p.Answers.Single(a => a.QuestionId == 1).Selected);
        Assert.Null(p.Answers.Single(a => a.QuestionId == 2).Selected);
        string wire = Encoding.UTF8.GetString(ExamJson.SerializeSubmit(p));
        Assert.DoesNotContain("correctAnswer", wire);
    }

    [Fact]
    public void ResentStartExam_KeepsAnswers_UpdatesClock()
    {
        ExamSession s = NewSession(900);
        s.SelectAnswer(2, "A");
        s.UpdateRemaining(120);
        Assert.Equal("A", s.GetAnswer(2));
        Assert.InRange(s.RemainingSeconds, 119, 120);
    }

    [Fact]
    public void ZeroRemaining_IsTimeUp()
    {
        ExamSession s = NewSession(0);
        Assert.True(s.IsTimeUp);
    }
}
