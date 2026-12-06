using System.Drawing;
using System.Drawing.Imaging;
using System.Text;
using System.Text.Json;
using System.Text.RegularExpressions;
using LabAgent.Exam;
using LabAgent.Net;
using LabAgent.UI;

namespace LabAgent.Tests;

/// <summary>v1.15 – chống gian lận: eventId / severity, ảnh bằng chứng (docs/01 0x0025 / 0x0026, docs/04 §18).</summary>
public class EvidenceV115Tests
{
    private static readonly byte[] TinyJpeg = { 0xFF, 0xD8, 0xFF, 0xD9 };

    private sealed class FakeCapture : IEvidenceCapture
    {
        public int Calls;

        public CapturedScreen? Capture()
        {
            Interlocked.Increment(ref Calls);
            return new CapturedScreen(TinyJpeg, "chrome.exe", "Google – Chrome", 2);
        }
    }

    private sealed class Harness
    {
        public readonly FakeCapture Capture = new();
        public readonly List<(ushort Op, byte[] Payload)> Sent = new();
        public readonly List<TimeSpan> Delays = new();
        public DateTime Now = new(2026, 12, 5, 2, 31, 0, DateTimeKind.Utc);
        public bool Online = true;
        public readonly EvidenceService Service;

        public Harness()
        {
            Service = new EvidenceService(Capture, (op, payload) =>
                {
                    lock (Sent)
                    {
                        if (!Online)
                        {
                            return Task.FromResult(false);
                        }

                        Sent.Add((op, payload));
                        return Task.FromResult(true);
                    }
                },
                utcNow: () => Now,
                localNow: () => new DateTime(2026, 12, 5, 9, 31, 2),
                delay: d =>
                {
                    lock (Delays)
                    {
                        Delays.Add(d);
                    }

                    return Task.CompletedTask;
                });
        }
    }

    private static ExamViolation Warn(string type, int examId = 7) => ExamController.BuildViolation(examId, type, "x");

    private static JsonElement Meta(byte[] payload)
    {
        Assert.True(EvidencePayload.TryDecode(payload, out byte[] json, out byte[] jpeg));
        Assert.Equal(TinyJpeg, jpeg);
        return JsonDocument.Parse(json).RootElement;
    }

    // ---------------- Opcodes + encoder ----------------

    [Fact]
    public void NewOpcodes_AreRegistered()
    {
        Assert.Equal(0x0025, Opcodes.ViolationEvidence);
        Assert.Equal(0x0026, Opcodes.CaptureEvidence);
        Assert.Equal("VIOLATION_EVIDENCE", Opcodes.Name(Opcodes.ViolationEvidence));
        Assert.Equal("CAPTURE_EVIDENCE", Opcodes.Name(Opcodes.CaptureEvidence));
    }

    [Fact]
    public void Encoder_MatchesContractTestVector()
    {
        byte[] json = Encoding.UTF8.GetBytes("{\"examId\":1}");
        Assert.Equal(12, json.Length);

        byte[] payload = EvidencePayload.Encode(json, TinyJpeg);

        byte[] expected =
        {
            0x00, 0x00, 0x00, 0x0C, 0x7B, 0x22, 0x65, 0x78, 0x61, 0x6D, 0x49, 0x64, 0x22, 0x3A, 0x31, 0x7D,
            0xFF, 0xD8, 0xFF, 0xD9,
        };
        Assert.Equal(expected, payload);

        Assert.True(EvidencePayload.TryDecode(payload, out byte[] j, out byte[] img));
        Assert.Equal(json, j);
        Assert.Equal(TinyJpeg, img);
    }

    [Fact]
    public void Decoder_RejectsImpossibleLength()
    {
        Assert.False(EvidencePayload.TryDecode(new byte[] { 0, 0, 0 }, out _, out _));
        Assert.False(EvidencePayload.TryDecode(new byte[] { 0, 0, 0, 9, 1, 2 }, out _, out _));
    }

    // ---------------- eventId / severity ----------------

    [Fact]
    public void EventId_IsEDashEightLowercaseHex_AndUnique()
    {
        var ids = new HashSet<string>();
        for (int i = 0; i < 200; i++)
        {
            string id = EvidencePayload.NewEventId();
            Assert.Matches(new Regex("^e-[0-9a-f]{8}$"), id);
            Assert.True(EvidencePayload.IsValidEventId(id));
            ids.Add(id);
        }

        Assert.True(ids.Count >= 199);
    }

    [Theory]
    [InlineData("r-5b2e0d11", true)]
    [InlineData("A_z-09", true)]
    [InlineData("", false)]
    [InlineData(null, false)]
    [InlineData("có dấu", false)]
    [InlineData("a b", false)]
    public void EventId_Validation(string? id, bool valid) => Assert.Equal(valid, EvidencePayload.IsValidEventId(id));

    [Fact]
    public void EventId_LongerThan40_IsInvalid()
    {
        Assert.True(EvidencePayload.IsValidEventId(new string('a', 40)));
        Assert.False(EvidencePayload.IsValidEventId(new string('a', 41)));
    }

    [Fact]
    public void WarnViolation_HasEventIdAndSeverityOnTheWire()
    {
        ExamViolation v = Warn(ExamViolation.UsbDevice);
        Assert.Equal("WARN", v.Severity);
        Assert.Matches("^e-[0-9a-f]{8}$", v.EventId!);

        JsonElement json = JsonDocument.Parse(ProtocolJson.Serialize(v)).RootElement;
        Assert.Equal(7, json.GetProperty("examId").GetInt32());
        Assert.Equal("USB_DEVICE", json.GetProperty("violationType").GetString());
        Assert.Equal(v.EventId, json.GetProperty("eventId").GetString());
        Assert.Equal("WARN", json.GetProperty("severity").GetString());
    }

    [Fact]
    public async Task SweepViolation_IsInfo_AndNeverCaptured()
    {
        ExamViolation v = ExamController.BuildSweepViolation(7, new[] { "zalo.exe", "chrome.exe" });
        Assert.Equal(ExamViolation.ToolBlocked, v.ViolationType);
        Assert.Equal("INFO", v.Severity);
        Assert.Null(v.EventId);
        Assert.StartsWith("Khi phát đề đã tắt 2 chương trình", v.Details);
        Assert.False(EvidenceService.ShouldCapture(v));

        var h = new Harness();
        Assert.Null(h.Service.OnViolation(v, Task.CompletedTask));
        await Task.Delay(20);
        Assert.Equal(0, h.Capture.Calls);
        Assert.Empty(h.Sent);
    }

    [Fact]
    public void SweepDetails_CutsAfter15Names()
    {
        string d = ExamController.ToolSweepDetails(Enumerable.Range(1, 17).Select(i => $"p{i}.exe").ToList());
        Assert.StartsWith("Khi phát đề đã tắt 17 chương trình đang chạy: p1.exe", d);
        Assert.EndsWith("p15.exe … (+2)", d);
    }

    // ---------------- rate limiter ----------------

    [Fact]
    public void RateLimiter_OnePerTypePer20Seconds()
    {
        var l = new EvidenceRateLimiter();
        var t0 = new DateTime(2026, 12, 5, 0, 0, 0, DateTimeKind.Utc);
        Assert.True(l.TryAcquire(7, "FOCUS_LOST", t0));
        Assert.False(l.TryAcquire(7, "FOCUS_LOST", t0.AddSeconds(19.9)));
        Assert.True(l.TryAcquire(7, "USB_DEVICE", t0.AddSeconds(1)));   // other type: own window
        Assert.True(l.TryAcquire(7, "FOCUS_LOST", t0.AddSeconds(20)));
        Assert.Equal(3, l.Count);
    }

    [Fact]
    public void RateLimiter_ManualSkips20s_ButCountsToward40()
    {
        var l = new EvidenceRateLimiter();
        var t = new DateTime(2026, 12, 5, 0, 0, 0, DateTimeKind.Utc);
        for (int i = 0; i < 39; i++)
        {
            Assert.True(l.TryAcquire(7, null, t)); // MANUAL, same instant
        }

        Assert.True(l.TryAcquire(7, "FOCUS_LOST", t));
        Assert.Equal(40, l.Count);
        Assert.False(l.TryAcquire(7, null, t.AddMinutes(5)));
        Assert.False(l.TryAcquire(7, "USB_DEVICE", t.AddMinutes(5)));

        Assert.True(l.TryAcquire(8, "FOCUS_LOST", t)); // new exam = new session
        Assert.Equal(1, l.Count);
    }

    [Fact]
    public async Task OverLimit_ViolationGetsNoImage()
    {
        var h = new Harness();
        await h.Service.OnViolation(Warn(ExamViolation.UsbDevice), Task.CompletedTask)!;
        Assert.Null(h.Service.OnViolation(Warn(ExamViolation.UsbDevice), Task.CompletedTask));
        h.Now = h.Now.AddSeconds(21);
        await h.Service.OnViolation(Warn(ExamViolation.UsbDevice), Task.CompletedTask)!;
        Assert.Equal(2, h.Capture.Calls);
        Assert.Equal(2, h.Sent.Count);
    }

    // ---------------- capture + send ----------------

    [Fact]
    public async Task ViolationEvidence_PayloadMeta()
    {
        var h = new Harness();
        ExamViolation v = Warn(ExamViolation.UsbDevice);
        await h.Service.OnViolation(v, Task.CompletedTask)!;

        (ushort op, byte[] payload) = Assert.Single(h.Sent);
        Assert.Equal(Opcodes.ViolationEvidence, op);
        JsonElement m = Meta(payload);
        Assert.Equal(7, m.GetProperty("examId").GetInt32());
        Assert.Equal(v.EventId, m.GetProperty("eventId").GetString());
        Assert.Equal("VIOLATION", m.GetProperty("kind").GetString());
        Assert.Equal("USB_DEVICE", m.GetProperty("violationType").GetString());
        Assert.Equal("2026-12-05T09:31:02", m.GetProperty("capturedAt").GetString());
        Assert.Equal("chrome.exe", m.GetProperty("foregroundProcess").GetString());
        Assert.Equal("Google – Chrome", m.GetProperty("foregroundTitle").GetString());
        Assert.Equal(2, m.GetProperty("screens").GetInt32());
        Assert.Empty(h.Delays); // only FOCUS_LOST waits
    }

    [Fact]
    public async Task FocusLost_Waits300msBeforeCapture()
    {
        var h = new Harness();
        await h.Service.OnViolation(Warn(ExamViolation.FocusLost), Task.CompletedTask)!;
        Assert.Equal(new[] { TimeSpan.FromMilliseconds(300) }, h.Delays);
        Assert.Single(h.Sent);
    }

    [Fact]
    public async Task Evidence_IsSentOnlyAfterTheViolation()
    {
        var h = new Harness();
        var violationSent = new TaskCompletionSource<bool>(TaskCreationOptions.RunContinuationsAsynchronously);
        Task run = h.Service.OnViolation(Warn(ExamViolation.MultiMonitor), violationSent.Task)!;

        await Task.Delay(100);
        Assert.Empty(h.Sent);

        violationSent.SetResult(true);
        await run;
        Assert.Single(h.Sent);
    }

    // ---------------- CAPTURE_EVIDENCE ----------------

    [Fact]
    public async Task CaptureRequest_IgnoredWithoutSessionOrForOtherExam()
    {
        var h = new Harness();
        Assert.Null(h.Service.OnCaptureRequest(null, new CaptureEvidenceRequest(7, "r-5b2e0d11")));
        Assert.Null(h.Service.OnCaptureRequest(8, new CaptureEvidenceRequest(7, "r-5b2e0d11")));
        Assert.Null(h.Service.OnCaptureRequest(7, new CaptureEvidenceRequest(7, null)));
        Assert.Null(h.Service.OnCaptureRequest(7, new CaptureEvidenceRequest(7, "bad id!")));
        Assert.Null(h.Service.OnCaptureRequest(7, null));
        await Task.Delay(20);
        Assert.Equal(0, h.Capture.Calls);
        Assert.Empty(h.Sent);
    }

    [Fact]
    public async Task CaptureRequest_ForCurrentExam_SendsManual()
    {
        var h = new Harness();
        var req = ProtocolJson.Parse<CaptureEvidenceRequest>(Encoding.UTF8.GetBytes("{\"examId\":7,\"requestId\":\"r-5b2e0d11\"}"))!;
        await h.Service.OnCaptureRequest(7, req)!;
        await h.Service.OnCaptureRequest(7, req)!; // MANUAL: no 20 s rule

        Assert.Equal(2, h.Sent.Count);
        JsonElement m = Meta(h.Sent[0].Payload);
        Assert.Equal("MANUAL", m.GetProperty("kind").GetString());
        Assert.Equal("r-5b2e0d11", m.GetProperty("eventId").GetString());
        Assert.Equal(JsonValueKind.Null, m.GetProperty("violationType").ValueKind);
    }

    // ---------------- offline queue ----------------

    [Fact]
    public async Task Offline_KeepsNewestFive_AndFlushesThemInOrder()
    {
        var h = new Harness { Online = false };
        var req = new List<string>();
        for (int i = 1; i <= 7; i++)
        {
            string id = $"r-{i}";
            req.Add(id);
            await h.Service.OnCaptureRequest(7, new CaptureEvidenceRequest(7, id))!;
        }

        Assert.Equal(5, h.Service.QueuedCount);
        Assert.Empty(h.Sent);

        h.Online = true;
        await h.Service.FlushAsync(id => id == 7);
        Assert.Equal(0, h.Service.QueuedCount);
        Assert.Equal(new[] { "r-3", "r-4", "r-5", "r-6", "r-7" },
            h.Sent.Select(s => Meta(s.Payload).GetProperty("eventId").GetString()).ToArray());
    }

    [Fact]
    public async Task Flush_DropsImagesOfExamsNoLongerHeld()
    {
        var h = new Harness { Online = false };
        await h.Service.OnCaptureRequest(6, new CaptureEvidenceRequest(6, "r-old"))!;
        await h.Service.OnCaptureRequest(7, new CaptureEvidenceRequest(7, "r-new"))!;

        h.Online = true;
        await h.Service.FlushAsync(id => id == 7);
        Assert.Equal("r-new", Meta(Assert.Single(h.Sent).Payload).GetProperty("eventId").GetString());
    }

    [Fact]
    public void EvidenceQueue_RequeueKeepsOrderAndCapacity()
    {
        var q = new EvidenceQueue();
        for (int i = 1; i <= 6; i++)
        {
            PendingEvidence? dropped = q.Enqueue(new PendingEvidence(7, $"e{i}", Array.Empty<byte>()));
            Assert.Equal(i == 6 ? "e1" : null, dropped?.EventId);
        }

        (IReadOnlyList<PendingEvidence> send, _) = q.TakeAll(_ => true);
        Assert.Equal(new[] { "e2", "e3", "e4", "e5", "e6" }, send.Select(e => e.EventId));

        q.Enqueue(new PendingEvidence(7, "e7", Array.Empty<byte>()));
        q.Requeue(send.Skip(2).ToList()); // e4..e6 back in front of e7
        Assert.Equal(new[] { "e4", "e5", "e6", "e7" }, q.TakeAll(_ => true).Send.Select(e => e.EventId));
    }

    // ---------------- JPEG size rules ----------------

    [Fact]
    public void Fit_LongestSideAtMost1600()
    {
        Assert.Equal(new Size(1600, 450), EvidenceJpeg.Fit(new Size(3840, 1080), 1600));
        Assert.Equal(new Size(900, 1600), EvidenceJpeg.Fit(new Size(1080, 1920), 1600));
        Assert.Equal(new Size(1366, 768), EvidenceJpeg.Fit(new Size(1366, 768), 1600));
    }

    [Fact]
    public void EncodeWithinLimit_LowersQualityThenDownscales()
    {
        var calls = new List<(Size, int)>();
        // fake size model: bytes = pixels × quality / 100
        (byte[] jpeg, Size size, int q) = EvidenceJpeg.EncodeWithinLimit(new Size(3200, 1800), (s, quality) =>
        {
            calls.Add((s, quality));
            return new byte[s.Width * s.Height * quality / 100];
        }, maxBytes: 300_000);

        Assert.Equal((new Size(1600, 900), 60), calls[0]);
        Assert.Equal(45, calls[1].Item2);
        Assert.Equal(30, calls[2].Item2);
        Assert.True(calls.Count > 3); // 1600×900×0.3 = 432 000 > 300 000 → downscaled
        Assert.All(calls.Skip(3), c => Assert.Equal(30, c.Item2));
        Assert.True(jpeg.Length <= 300_000);
        Assert.Equal(30, q);
        Assert.True(size.Width < 1600);
    }

    [Fact]
    public void EncodeWithinLimit_FirstQualityWhenSmallEnough()
    {
        (byte[] _, Size size, int q) = EvidenceJpeg.EncodeWithinLimit(new Size(1920, 1080), (s, quality) => new byte[1000]);
        Assert.Equal(60, q);
        Assert.Equal(new Size(1600, 900), size);
    }

    [Fact]
    public void Encode_RealGeneratedBitmap_FitsLimit()
    {
        using var bmp = new Bitmap(2400, 1350, PixelFormat.Format24bppRgb);
        var rng = new Random(42);
        var data = bmp.LockBits(new Rectangle(0, 0, bmp.Width, bmp.Height), ImageLockMode.WriteOnly, PixelFormat.Format24bppRgb);
        var bytes = new byte[data.Stride * data.Height];
        rng.NextBytes(bytes); // noise: worst case for JPEG
        System.Runtime.InteropServices.Marshal.Copy(bytes, 0, data.Scan0, bytes.Length);
        bmp.UnlockBits(data);

        (byte[] jpeg, Size size, _) = EvidenceJpeg.Encode(bmp, maxBytes: 200_000);

        Assert.True(jpeg.Length <= 200_000, $"{jpeg.Length} B");
        Assert.True(Math.Max(size.Width, size.Height) <= 1600);
        Assert.Equal(0xFF, jpeg[0]);
        Assert.Equal(0xD8, jpeg[1]);
    }

    [Fact]
    public void CapturedAt_IsLocalIsoSeconds()
        => Assert.Equal("2026-12-05T09:31:02", ViolationEvidenceMeta.FormatCapturedAt(new DateTime(2026, 12, 5, 9, 31, 2, 500)));

    [Fact]
    public void KioskNotice_MatchesContract()
        => Assert.Equal("Bài kiểm tra được giám sát: khi có vi phạm, màn hình sẽ được chụp lại làm bằng chứng gửi giảng viên.",
            ExamKioskForm.ProctoringNotice);

    [Fact]
    public void FocusLostDetails_IsVietnamese_WithIntrudingProcess()
    {
        Assert.Equal("Chuyển sang cửa sổ khác ngoài bài thi: chrome.exe", LabAgent.Exam.ExamController.FocusLostDetails("chrome.exe"));
        Assert.Equal("Chuyển sang cửa sổ khác ngoài bài thi", LabAgent.Exam.ExamController.FocusLostDetails(null));
        Assert.Equal("Chuyển sang cửa sổ khác ngoài bài thi", LabAgent.Exam.ExamController.FocusLostDetails("  "));
    }
}
