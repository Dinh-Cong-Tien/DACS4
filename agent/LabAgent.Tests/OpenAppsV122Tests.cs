using System.Text.Json;
using LabAgent.Monitoring;
using LabAgent.Net;
using Xunit;

namespace LabAgent.Tests;

/// <summary>v1.22 <c>METRICS_REPORT.openApps</c>: every app window on the screen, not only the foreground one.</summary>
public class OpenAppsV122Tests
{
    private sealed class FakeWindows : IActivityPlatform
    {
        public readonly Dictionary<IntPtr, (uint Pid, string Title)> Windows = new();
        public readonly Dictionary<uint, string?> Names = new();
        public List<IntPtr> ZOrder = new();
        public IntPtr Foreground;
        public int NameCalls;
        public uint Own = 999;

        public IntPtr GetForegroundWindow() => Foreground;
        public uint GetWindowProcessId(IntPtr hwnd) => Windows[hwnd].Pid;
        public string GetWindowTitle(IntPtr hwnd) => Windows[hwnd].Title;
        public string? GetProcessName(uint pid)
        {
            NameCalls++;
            return Names.GetValueOrDefault(pid);
        }

        public uint? GetLastInputTick() => 0;
        public long TickCount64 => 0;
        public IReadOnlyList<IntPtr> AppWindows() => ZOrder;
        public uint OwnProcessId => Own;

        public void Add(int h, uint pid, string? name, string title)
        {
            Windows[h] = (pid, title);
            Names[pid] = name;
            ZOrder.Add(h);
        }
    }

    [Fact]
    public void OpenApps_ForegroundFirst_ThenZOrder_SkipsOwnBlankAndDuplicates()
    {
        var f = new FakeWindows();
        f.Add(1, 10, "chrome.exe", "Tài liệu Java - Google Chrome");
        f.Add(2, 20, "Zalo.exe", "Zalo");
        f.Add(3, 30, "Code.exe", "Main.java - Visual Studio Code");
        f.Add(4, 999, "LabAgent.exe", "LabMaster");     // the agent itself
        f.Add(5, 40, "notepad.exe", "   ");             // blank title
        f.Add(6, 10, "chrome.exe", "Tài liệu Java - Google Chrome"); // same app + title
        f.Foreground = 3;

        List<ActiveAppDto> apps = new ActivityProbe(f).OpenApps();

        Assert.Equal(new[] { "Code.exe", "chrome.exe", "Zalo.exe" }, apps.Select(a => a.Process));
        Assert.Equal("Zalo", apps[2].Title);
    }

    [Fact]
    public void OpenApps_CapsAt20_AndCachesProcessNames()
    {
        var f = new FakeWindows();
        for (int i = 1; i <= 30; i++)
        {
            f.Add(i, (uint)i, $"app{i}.exe", $"Cửa sổ {i}");
        }

        var probe = new ActivityProbe(f);
        Assert.Equal(ActivityProbe.MaxOpenApps, probe.OpenApps().Count);
        int calls = f.NameCalls;
        probe.OpenApps();
        Assert.Equal(calls, f.NameCalls); // names cached per pid
    }

    [Fact]
    public void OpenApps_NoWindows_Empty()
    {
        Assert.Empty(new ActivityProbe(new FakeWindows()).OpenApps());
    }

    [Fact]
    public void MetricsReport_SerializesOpenApps_OnlyWhenSet()
    {
        var m = new MetricsReport(1, 2, 3);
        Assert.DoesNotContain("openApps", JsonSerializer.Serialize(m));
        string json = JsonSerializer.Serialize(m with { OpenApps = new[] { ActiveAppDto.Create("Zalo.exe", "Zalo") } });
        Assert.Contains("\"openApps\":[{\"process\":\"Zalo.exe\",\"title\":\"Zalo\"}]", json);
    }
}
