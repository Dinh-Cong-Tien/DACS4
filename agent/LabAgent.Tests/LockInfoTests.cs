using LabAgent.Core;
using LabAgent.Net;

namespace LabAgent.Tests;

/// <summary>v1.7 lock-screen details (docs/04 §3): teacher, time, countdown of a time-limited lock.</summary>
public class LockInfoTests
{
    private static readonly DateTimeOffset Now = new(2026, 11, 20, 9, 30, 0, TimeSpan.FromHours(7));

    [Fact]
    public void Payload_ParsesFromAndAutoUnlock()
    {
        LockMachinePayload p = ProtocolJson.Parse<LockMachinePayload>(
            "{\"message\":\"Tập trung\",\"from\":\"Nguyễn Văn A\",\"autoUnlockSeconds\":300}"u8.ToArray())!;
        Assert.Equal("Nguyễn Văn A", p.From);
        Assert.Equal(300, p.AutoUnlockSeconds);
        LockMachinePayload old = ProtocolJson.Parse<LockMachinePayload>("{\"message\":\"x\"}"u8.ToArray())!;
        Assert.Null(old.From);
        Assert.Null(old.AutoUnlockSeconds);
    }

    [Fact]
    public void Detail_WithTeacherAndCountdown()
    {
        LockInfo i = LockInfo.FromPayload(" Nguyễn Văn A ", 300, Now);
        Assert.Equal("Khóa bởi Nguyễn Văn A lúc 09:30 · Tự mở khóa sau 05:00 (lúc 09:35)", i.DetailText(Now));
        Assert.Equal("Khóa bởi Nguyễn Văn A lúc 09:30 · Tự mở khóa sau 03:20 (lúc 09:35)", i.DetailText(Now.AddSeconds(100)));
        Assert.Equal("Khóa bởi Nguyễn Văn A lúc 09:30 · Sắp mở khóa…", i.DetailText(Now.AddSeconds(301)));
    }

    [Fact]
    public void Detail_HoursAndNoTeacher()
    {
        LockInfo i = LockInfo.FromPayload(null, 2 * 3600 + 5, Now);
        Assert.StartsWith("Khóa lúc 09:30 · Tự mở khóa sau 2:00:05", i.DetailText(Now));
    }

    [Theory]
    [InlineData(null)]
    [InlineData(0)]
    [InlineData(-5)]
    [InlineData(5 * 60 * 60)] // > 4 h: ignored (server max 240 min)
    public void InvalidAutoUnlock_NoCountdown(int? seconds)
    {
        LockInfo i = LockInfo.FromPayload("GV", seconds, Now);
        Assert.Null(i.AutoUnlockAt);
        Assert.Equal("Khóa bởi GV lúc 09:30", i.DetailText(Now));
    }

    [Fact]
    public void LongTeacherName_Truncated()
    {
        LockInfo i = LockInfo.FromPayload(new string('a', 150), null, Now);
        Assert.Equal(LockInfo.MaxFromLength, i.From!.Length);
    }
}
