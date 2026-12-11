using LabAgent.Core;
using LabAgent.Security;
using Xunit;

namespace LabAgent.Tests;

/// <summary>
/// v1.8.4 (docs/04 §3): the screen lock keeps the desktop visible, swallows every PHYSICAL key / mouse event and lets
/// the teacher's remote control (injected SendInput) through.
/// </summary>
public class FreezeLockTests
{
    private const int LLKHF_INJECTED = 0x10;
    private const int LLKHF_ALTDOWN = 0x20;
    private const int LLMHF_INJECTED = 0x01;

    [Theory]
    [InlineData(0)]                // plain letter key
    [InlineData(LLKHF_ALTDOWN)]    // Alt+…
    public void Frozen_PhysicalKey_Blocked(int flags) => Assert.True(KeyboardHookManager.ShouldBlockFrozenKey(flags));

    [Theory]
    [InlineData(LLKHF_INJECTED)]
    [InlineData(LLKHF_INJECTED | LLKHF_ALTDOWN)] // remote control may even use Alt+Tab
    public void Frozen_InjectedKey_Passes(int flags) => Assert.False(KeyboardHookManager.ShouldBlockFrozenKey(flags));

    [Fact]
    public void Frozen_PhysicalMouse_Blocked() => Assert.True(KeyboardHookManager.ShouldBlockFrozenMouse(0));

    [Fact]
    public void Frozen_InjectedMouse_Passes() => Assert.False(KeyboardHookManager.ShouldBlockFrozenMouse(LLMHF_INJECTED));

    [Fact]
    public void NotFrozen_ShortcutRulesUnchanged()
    {
        Assert.False(KeyboardHookManager.ShouldBlock(0x41, 0, ctrlDown: false)); // 'A' still types in the Kiosk
        Assert.True(KeyboardHookManager.ShouldBlock(0x09, LLKHF_ALTDOWN, ctrlDown: false)); // Alt+Tab
    }

    [Fact]
    public void Lock_SetsFreeze_UnlockClears()
    {
        var hook = new FakeHook();
        var state = new AgentState(hook);
        state.IsScreenLocked = true;
        state.ApplyState();
        Assert.True(hook.FreezeAll);
        Assert.True(hook.IsInstalled);

        state.IsScreenLocked = false;
        state.ApplyState();
        Assert.False(hook.FreezeAll);
        Assert.False(hook.IsInstalled);
    }

    [Fact]
    public void Kiosk_NotFrozen_EvenWithPendingLock()
    {
        var hook = new FakeHook();
        var state = new AgentState(hook);
        state.IsKioskModeActive = true;
        state.PendingLock = "khóa sau khi thi";
        state.ApplyState();
        Assert.False(hook.FreezeAll); // the student must still type answers
        Assert.True(hook.IsInstalled);
    }

    [Fact]
    public void BroadcastOnly_NotFrozen()
    {
        var hook = new FakeHook();
        var state = new AgentState(hook) { BroadcastRequested = new BroadcastTarget(System.Net.IPAddress.Parse("239.255.42.99"), 5005) };
        state.ApplyState();
        Assert.False(hook.FreezeAll);
        Assert.True(hook.IsInstalled);
    }

    [Fact]
    public void FailSafe_ClearsFreeze()
    {
        var hook = new FakeHook();
        var state = new AgentState(hook);
        state.IsScreenLocked = true;
        state.ApplyState();
        state.ClearForFailSafe();
        state.ApplyState();
        Assert.False(hook.FreezeAll);
        Assert.False(hook.IsInstalled);
    }

    [Fact]
    public void Notice_Text()
    {
        var at = new DateTimeOffset(2026, 11, 27, 9, 30, 0, TimeSpan.Zero);
        var info = LockInfo.FromPayload("Nguyễn Văn A", 600, at);
        string t = LockNotice.LockedText("Tập trung nghe giảng", info, "người quản lý");
        Assert.StartsWith("Máy đang bị khóa bởi Nguyễn Văn A – bàn phím và chuột tạm ngưng", t);
        Assert.Contains("Tập trung nghe giảng", t);
        Assert.Contains("Tự mở khóa lúc", t);
        Assert.Contains("bởi giảng viên", LockNotice.LockedText(null, null, "giảng viên"));
        Assert.True(LockNotice.LockedText(new string('x', 600), null, null).Length <= LockNotice.MaxLength);
    }

    private const int LLKHF_UP = 0x80;

    [Theory]
    [InlineData(0x10)] // Shift giữ từ trước khi khóa / vào màn hình câu hỏi
    [InlineData(0xA2)] // LCtrl
    [InlineData(0xA4)] // LAlt
    [InlineData(0x41)] // 'A'
    public void KeyUp_OfHeldKey_PassesSoNoModifierStaysStuck(int vk)
    {
        Assert.False(KeyboardHookManager.ShouldBlockFrozenKey(vk, LLKHF_UP));
        Assert.False(KeyboardHookManager.ShouldBlockExamKey(vk, LLKHF_UP, false, blockInjected: true, blockAllKeys: true));
        Assert.True(KeyboardHookManager.ShouldBlockFrozenKey(vk, 0));                                              // nhấn vẫn bị chặn
        Assert.True(KeyboardHookManager.ShouldBlockExamKey(vk, 0, false, blockInjected: false, blockAllKeys: true));
    }

    [Theory]
    [InlineData(0x5B)] // LWin: Start mở khi NHẢ phím
    [InlineData(0x5C)]
    [InlineData(0x2C)] // Print Screen
    [InlineData(0x1B)] // Esc (Ctrl+Esc)
    public void KeyUp_OfShortcutKeys_StillBlocked(int vk)
    {
        Assert.True(KeyboardHookManager.ShouldBlockFrozenKey(vk, LLKHF_UP));
        Assert.True(KeyboardHookManager.ShouldBlockExamKey(vk, LLKHF_UP | (vk == 0x1B ? LLKHF_ALTDOWN : 0), false, blockInjected: false, blockAllKeys: true));
    }
}
