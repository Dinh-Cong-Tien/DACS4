using System.Drawing;
using LabAgent.Remote;

namespace LabAgent.Tests;

/// <summary>v1.7 remote control: aspect-correct frames and "send text".</summary>
public class RemoteV17Tests
{
    // v1.8.3: khung tối đa 1920×1080 (trước 1280×720) – giữ tỉ lệ, không phóng to, kích thước chẵn
    [Theory]
    [InlineData(1920, 1080, 1920, 1080)]  // 16:9 – nguyên bản Full HD
    [InlineData(2560, 1440, 1920, 1080)]  // 2K 16:9
    [InlineData(1920, 1200, 1728, 1080)]  // 16:10 – không bị kéo giãn
    [InlineData(2560, 1600, 1728, 1080)]
    [InlineData(1366, 768, 1366, 768)]    // nhỏ hơn khung: không phóng to
    [InlineData(1280, 1024, 1280, 1024)]
    [InlineData(800, 600, 800, 600)]
    [InlineData(3840, 1080, 1920, 540)]   // siêu rộng
    public void FitSize(int sw, int sh, int ew, int eh)
    {
        Size s = ScreenCapturer.FitSize(new Size(sw, sh));
        Assert.Equal(new Size(ew, eh), s);
        Assert.Equal(0, s.Width % 2);
        Assert.Equal(0, s.Height % 2);
    }

    [Fact]
    public void FitSize_Invalid_Default() => Assert.Equal(new Size(1920, 1080), ScreenCapturer.FitSize(Size.Empty));

    [Theory]
    [InlineData(1920, 1080, 1920, 1080, true)]   // laptop Full HD: nén thẳng, không vẽ lại
    [InlineData(1728, 1080, 1920, 1200, false)]  // phải thu nhỏ
    [InlineData(1364, 766, 1365, 767, true)]     // màn hình lẻ: FitSize làm chẵn → vẫn chụp thẳng, không vẽ lại mờ
    [InlineData(1364, 768, 1365, 768, true)]
    [InlineData(1362, 766, 1365, 767, false)]    // nhỏ hơn > 1 px → thật sự thu nhỏ
    [InlineData(1366, 768, 1365, 767, false)]    // khung ra lớn hơn màn hình → không thể chụp thẳng
    public void IsNativeSize(int ow, int oh, int sw, int sh, bool expected)
        => Assert.Equal(expected, ScreenCapturer.IsNativeSize(new System.Drawing.Size(ow, oh), new System.Drawing.Size(sw, sh)));

    [Theory]
    [InlineData(0, 0, 100, 0)]                      // chưa gửi gì → không chờ
    [InlineData(4096 * 1024, 0, 400, 600)]          // hết ngân sách sau 400 ms → chờ nốt 600 ms
    [InlineData(4096 * 1024 - 1, 0, 400, 0)]        // còn ngân sách
    [InlineData(5 * 1024 * 1024, 0, 1000, 0)]       // cửa sổ 1 s đã hết → không chờ thêm
    // (ngân sách v1.8.5 = 2,5 MB/s)
    public void BudgetWaitMs(long bytes, long startMs, long nowMs, int expected)
        => Assert.Equal(expected, ScreenCapturer.BudgetWaitMs(bytes, startMs, nowMs));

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
