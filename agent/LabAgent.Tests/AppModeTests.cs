using LabAgent.Config;
using LabAgent.Core;
using Xunit;

namespace LabAgent.Tests;

/// <summary>v1.8.2 "chế độ ứng dụng" (docs/04 §0b): opened from a shortcut, "Thoát" from the tray unless input-locked.</summary>
public class AppModeTests
{
    [Fact]
    public void ExitItem_EnabledWhenFree()
        => Assert.Equal((AppModeExit.ExitText, true), AppModeExit.Item(inputLocked: false));

    [Fact]
    public void ExitItem_DisabledWhileLockedExamOrBroadcast()
    {
        (string text, bool enabled) = AppModeExit.Item(inputLocked: true);
        Assert.False(enabled);
        Assert.Equal(AppModeExit.BlockedText, text);
    }

    [Fact]
    public void Cli_AppMode_TurnsOnExit_AndKeepsServer()
    {
        CommandLineOptions o = CommandLineOptions.Parse(new[] { "--app-mode", "--server", "100.73.249.82" });
        var s = new AgentSettings();
        o.ApplyTo(s);
        Assert.True(s.AppMode);
        Assert.Equal("100.73.249.82", s.ServerHost);
        Assert.Empty(o.Errors);
    }

    [Fact]
    public void Cli_NoFlag_LabModeStays()
    {
        var s = new AgentSettings();
        CommandLineOptions.Parse(new[] { "--server", "10.0.0.5" }).ApplyTo(s);
        Assert.False(s.AppMode); // bản cài phòng lab (không truyền cờ) vẫn không có nút Thoát
    }

    [Fact]
    public void Cli_NoFlag_DoesNotDisableConfiguredAppMode()
    {
        var s = new AgentSettings { AppMode = true }; // gói release\AgentApp
        CommandLineOptions.Parse(Array.Empty<string>()).ApplyTo(s);
        Assert.True(s.AppMode);
    }

    [Fact]
    public void Settings_DefaultIsLabMode()
    {
        string path = Path.Combine(Path.GetTempPath(), "lm_appmode_" + Guid.NewGuid().ToString("N") + ".json");
        File.WriteAllText(path, "{\"ServerHost\":\"auto\",\"SecretToken\":\"x\"}");
        try
        {
            Assert.False(AgentSettings.Load(path).AppMode);
        }
        finally
        {
            File.Delete(path);
        }
    }

    [Fact]
    public void Settings_AppModeAndTailscaleHost_Load()
    {
        string path = Path.Combine(Path.GetTempPath(), "lm_appmode_" + Guid.NewGuid().ToString("N") + ".json");
        File.WriteAllText(path, "{\"ServerHost\":\"100.73.249.82\",\"SecretToken\":\"x\",\"appMode\":true}");
        try
        {
            AgentSettings s = AgentSettings.Load(path);
            Assert.True(s.AppMode);
            Assert.Equal("100.73.249.82", s.ServerHost);
        }
        finally
        {
            File.Delete(path);
        }
    }
}
