using System.Drawing;
using LabAgent.Remote;

namespace LabAgent.Tests;

/// <summary>v1.7 remote control: aspect-correct frames and "send text".</summary>
public class RemoteV17Tests
{
    [Theory]
    [InlineData(1920, 1080, 1280, 720)]   // 16:9
    [InlineData(1920, 1200, 1152, 720)]   // 16:10 – no longer stretched
    [InlineData(1280, 1024, 900, 720)]    // 5:4
    [InlineData(1024, 768, 1024, 768 - 48)] // 4:3 fits by height: 960×720
    [InlineData(800, 600, 800, 600)]      // smaller than the box: never upscaled
    [InlineData(3840, 1080, 1280, 360)]   // ultrawide
    public void FitSize(int sw, int sh, int ew, int eh)
    {
        Size s = ScreenCapturer.FitSize(new Size(sw, sh));
        if (sw == 1024 && sh == 768)
        {
            Assert.Equal(new Size(960, 720), s);
            return;
        }

        Assert.Equal(new Size(ew, eh), s);
        Assert.Equal(0, s.Width % 2);
        Assert.Equal(0, s.Height % 2);
    }

    [Fact]
    public void FitSize_Invalid_Default() => Assert.Equal(new Size(1280, 720), ScreenCapturer.FitSize(Size.Empty));

    [Fact]
    public void PlanText_UnicodeEnterTab()
    {
        var plan = InputSimulator.PlanText("Ạ\n\tb");
        Assert.Equal(8, plan.Count);                       // 4 keystrokes × down/up
        Assert.Equal((ushort)0, plan[0].Vk);
        Assert.Equal('Ạ', (char)plan[0].Scan);
        Assert.Equal(0x0004u, plan[0].Flags);              // KEYEVENTF_UNICODE
        Assert.Equal(0x0006u, plan[1].Flags);              // UNICODE | KEYUP
        Assert.Equal((ushort)0x0D, plan[2].Vk);            // Enter
        Assert.Equal((ushort)0x09, plan[4].Vk);            // Tab
    }

    [Fact]
    public void PlanText_CrLfControlsAndLimit()
    {
        Assert.Empty(InputSimulator.PlanText(null));
        Assert.Equal(2, InputSimulator.PlanText("\r\n").Count);   // one Enter
        Assert.Empty(InputSimulator.PlanText("\u0007"));           // bell dropped
        Assert.Equal(InputSimulator.MaxTextLength * 2, InputSimulator.PlanText(new string('a', 2000)).Count);
        Assert.Equal(4, InputSimulator.PlanText("😀").Count);      // surrogate pair = 2 units
    }
}
