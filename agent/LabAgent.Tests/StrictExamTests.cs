using LabAgent.Core;
using LabAgent.Focus;
using LabAgent.Remote;
using LabAgent.Security;
using Xunit;

namespace LabAgent.Tests;

/// <summary>v1.8.9 – chế độ thi nghiêm ngặt (docs/04 §3a).</summary>
public class StrictExamTests
{
    private const int LLKHF_INJECTED = 0x10;
    private const int LLMHF_INJECTED = 0x01;
    private const int VK_A = 0x41;
    private const int VK_SNAPSHOT = 0x2C;

    [Fact]
    public void IdentityScreen_PhysicalTypingAllowed_InjectedBlocked()
    {
        Assert.False(KeyboardHookManager.ShouldBlockExamKey(VK_A, 0, false, blockInjected: true, blockAllKeys: false));
        Assert.True(KeyboardHookManager.ShouldBlockExamKey(VK_A, LLKHF_INJECTED, false, blockInjected: true, blockAllKeys: false));
    }

    [Fact]
    public void QuestionScreen_AllKeysBlocked_EvenPhysical()
    {
        Assert.True(KeyboardHookManager.ShouldBlockExamKey(VK_A, 0, false, blockInjected: true, blockAllKeys: true));
    }

    [Fact]
    public void PrintScreen_AlwaysBlockedWhenHooked()
    {
        Assert.True(KeyboardHookManager.ShouldBlock(VK_SNAPSHOT, 0, false));
    }

    [Fact]
    public void Exam_InjectedMouseBlocked_PhysicalMouseWorks()
    {
        Assert.True(KeyboardHookManager.ShouldBlockMouse(LLMHF_INJECTED, freezeAll: false, blockInjected: true)); // UltraViewer / TeamViewer
        Assert.False(KeyboardHookManager.ShouldBlockMouse(0, freezeAll: false, blockInjected: true));           // chuột thật của sinh viên
    }

    [Fact]
    public void FreezeLock_StillLetsTeacherRemoteThrough()
    {
        Assert.False(KeyboardHookManager.ShouldBlockMouse(LLMHF_INJECTED, freezeAll: true, blockInjected: false));
        Assert.True(KeyboardHookManager.ShouldBlockMouse(0, freezeAll: true, blockInjected: false));
    }

    [Fact]
    public void State_KioskTurnsOnInjectedBlock_KeyboardLockFollowsScreen()
    {
        var hook = new FakeHook();
        var state = new AgentState(hook) { IsKioskModeActive = true };
        state.ApplyState();
        Assert.False(hook.BlockInjected); // v1.22: thi không chặn input "tiêm" (bộ gõ tiếng Việt)
        Assert.False(hook.BlockAllKeys); // màn hình nhập mã + họ tên

        state.ExamKeyboardLocked = true;   // sang màn hình câu hỏi
        state.UpdateHook();
        Assert.True(hook.BlockAllKeys);

        state.IsKioskModeActive = false;   // nộp bài xong
        state.ApplyState();
        Assert.False(hook.BlockInjected);
        Assert.False(hook.BlockAllKeys);
        Assert.False(hook.IsInstalled);
    }

    [Fact]
    public void FailSafe_ReleasesExamKeyboardLock()
    {
        var hook = new FakeHook();
        var state = new AgentState(hook) { IsKioskModeActive = true, ExamKeyboardLocked = true };
        state.ApplyState();
        state.ClearForFailSafe();
        state.ApplyState();
        Assert.False(hook.BlockAllKeys);
        Assert.False(hook.BlockInjected);
    }

    [Theory]
    [InlineData("UltraViewer_Desktop.exe", true)]
    [InlineData("TeamViewer.exe", true)]
    [InlineData("AnyDesk.exe", true)]
    [InlineData("chrome.exe", true)]
    [InlineData("Zalo.exe", true)]
    [InlineData("obs64.exe", true)]
    [InlineData("EVKey64.exe", false)] // bộ gõ tiếng Việt vẫn chạy (gõ họ tên)
    [InlineData("UniKeyNT.exe", false)]
    [InlineData("explorer.exe", false)] // tiến trình hệ thống
    [InlineData("cmd.exe", false)]      // cửa sổ lệnh cha của Agent (run_agent.bat)
    [InlineData("WindowsTerminal.exe", false)]
    public void ExamLockdown_ClosesEveryWindowedApp_ExceptImeAndSystem(string exe, bool kill)
    {
        Assert.Equal(kill, AppPolicyEnforcer.Decide(AppPolicyEnforcer.ExamLockdownPolicy, exe, hasVisibleWindow: true, pid: 5000, ownPid: 4242, ownName: "LabAgent"));
    }

    [Theory]
    [InlineData("svchost2.exe", true)]       // tool chạy ngầm tự đổi tên giống tiến trình hệ thống
    [InlineData("helper.exe", true)]         // không có cửa sổ, không có trong danh sách nào
    [InlineData("python.exe", true)]
    [InlineData("AutoHotkey64.exe", true)]
    [InlineData("svchost.exe", false)]       // hệ thống thật
    [InlineData("ctfmon.exe", false)]
    [InlineData("EVKey64.exe", false)]
    [InlineData("cmd.exe", false)]
    public void Lockdown_KillsBackgroundTools_EvenWithoutWindow(string exe, bool kill)
        => Assert.Equal(kill, AppPolicyEnforcer.DecideLockdown(exe, pid: 7000, ownPid: 4242, ownName: "LabAgent"));

    [Theory]
    [InlineData("backgroundTaskHost.exe")] // Windows tự khởi động lại theo nhu cầu → trước đây bị tắt + báo TOOL_BLOCKED lặp lại
    [InlineData("ShellHost.exe")]
    [InlineData("SystemSettingsBroker.exe")]
    [InlineData("UserOOBEBroker.exe")]
    [InlineData("WerFault.exe")]
    [InlineData("Widgets.exe")]
    [InlineData("WidgetService.exe")]
    public void Lockdown_SparesSelfRespawningWindowsHelpers(string exe)
        => Assert.False(AppPolicyEnforcer.DecideLockdown(exe, pid: 7000, ownPid: 4242, ownName: "LabAgent"));

    [Fact]
    public void Lockdown_NeverAgentOrIdle()
    {
        Assert.False(AppPolicyEnforcer.DecideLockdown("LabAgent.exe", 4242, 4242, "LabAgent"));
        Assert.False(AppPolicyEnforcer.DecideLockdown("whatever.exe", 4, 4242, "LabAgent"));
    }

    [Fact]
    public void ExamLockdown_NeverKillsTheAgentItself()
        => Assert.False(AppPolicyEnforcer.Decide(AppPolicyEnforcer.ExamLockdownPolicy, "LabAgent.exe", true, 4242, 4242, "LabAgent"));

    [Fact]
    public void Placeholder_v122_ShieldOff_ExamScreenIsNotHidden()
    {
        Assert.False(ExamCaptureShield.Enabled); // v1.22: giảng viên xem được màn hình sinh viên làm bài
        Assert.Equal(PlaceholderRenderer.DarkMessage, PlaceholderRenderer.MessageFor(ScreenState.Dark));
        ExamCaptureShield.Protect(IntPtr.Zero);
        try
        {
            Assert.False(ExamCaptureShield.Active);
            Assert.Equal(PlaceholderRenderer.DarkMessage, PlaceholderRenderer.MessageFor(ScreenState.Dark));
        }
        finally
        {
            ExamCaptureShield.Release(IntPtr.Zero);
        }
    }
}
