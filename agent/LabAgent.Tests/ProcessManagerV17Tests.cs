using LabAgent.Monitoring;
using LabAgent.Net;

namespace LabAgent.Tests;

/// <summary>v1.7 remote Task Manager depth: CPU %, CPU hogs listed, shared protected list, window titles.</summary>
public class ProcessManagerV17Tests
{
    private static (ProcessManager.Sample S, double? Cpu) Row(int pid, double mem, double? cpu)
        => (new ProcessManager.Sample(pid, "p" + pid, mem, TimeSpan.Zero), cpu);

    [Fact]
    public void CpuPercent_Maths()
    {
        // 250 ms of CPU in a 500 ms window on 4 cores = 12.5 %
        Assert.Equal(12.5, ProcessManager.CpuPercent(TimeSpan.FromMilliseconds(1000), TimeSpan.FromMilliseconds(1250), 500, 4));
        Assert.Equal(100, ProcessManager.CpuPercent(TimeSpan.Zero, TimeSpan.FromSeconds(10), 500, 1)); // clamped
        Assert.Equal(0, ProcessManager.CpuPercent(TimeSpan.FromSeconds(2), TimeSpan.FromSeconds(1), 500, 2)); // never negative
        Assert.Null(ProcessManager.CpuPercent(null, TimeSpan.Zero, 500, 4));
        Assert.Null(ProcessManager.CpuPercent(TimeSpan.Zero, TimeSpan.Zero, 0, 4));
    }

    [Fact]
    public void Select_TopByRam_PlusCpuHogs()
    {
        var rows = new List<(ProcessManager.Sample S, double? Cpu)>
        {
            Row(1, 500, 1), Row(2, 400, 0), Row(3, 300, null), Row(4, 10, 40), Row(5, 5, 4.9),
        };
        var chosen = ProcessManager.Select(rows, 2, 5.0);
        Assert.Equal(new[] { 1, 2, 4 }, chosen.Select(r => r.S.Pid)); // pid 4 small RAM but 40 % CPU
    }

    [Theory]
    [InlineData("ctfmon", true)]          // Vietnamese IME host – protected in v1.7 (was killable before)
    [InlineData("sihost.exe", true)]
    [InlineData("Explorer", true)]
    [InlineData("chrome", false)]
    [InlineData("zalo.exe", false)]
    public void SharedProtectedList(string name, bool expected) => Assert.Equal(expected, ProcessManager.IsProtected(99999, name));

    [Fact]
    public void CleanTitle()
    {
        Assert.Null(ProcessManager.CleanTitle(null));
        Assert.Null(ProcessManager.CleanTitle("   "));
        Assert.Equal("a b", ProcessManager.CleanTitle("a\tb"));
        Assert.Equal(ProcessManager.MaxTitleLength, ProcessManager.CleanTitle(new string('x', 500))!.Length);
    }

    [Fact]
    public void Dto_SerializesNewFields()
    {
        string json = System.Text.Encoding.UTF8.GetString(ProtocolJson.Serialize(
            new ProcessInfoDto(7, "chrome.exe", 420.5, 12.3, "Google", false)));
        Assert.Contains("\"cpuPercent\":12.3", json);
        Assert.Contains("\"windowTitle\":\"Google\"", json);
        Assert.Contains("\"isProtected\":false", json);
    }
}
