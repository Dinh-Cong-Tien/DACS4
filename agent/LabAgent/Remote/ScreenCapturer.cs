using System.Diagnostics;
using System.Drawing.Drawing2D;
using System.Drawing.Imaging;
using System.Runtime.InteropServices;
using LabAgent.Logging;

namespace LabAgent.Remote;

/// <summary>
/// Remote-desktop capture (docs/04 §5, task 3.1): primary screen (v1.12: or the display chosen by
/// <see cref="MonitorIndex"/>, docs/04 §17) → fit inside 1920×1080 (v1.8.3, was 1280×720)
/// bilinear → change detection (<see cref="FrameChangeDetector"/>: unchanged frames are not encoded/sent, keyframe 1 s)
/// → JPEG (quality 55, adaptive 30–65 to keep frames ≈ 70–140 KB) at ≤ 20 fps (v1.8.3, was 15) and ≤ 1.5 MB/s
/// (<see cref="MaxBytesPerSecond"/>: busy screens trade fps for sharpness on slow links) on ONE dedicated thread.
/// Bitmaps / Graphics / MemoryStream are reused.
/// The sink returns false when the frame was dropped (socket write lock busy) — frames are never queued.
/// Secure desktop / capture failure / pure-black screen (debounced, <see cref="ScreenAvailabilityTracker"/>) → a
/// same-size "screen unavailable" placeholder JPEG (<see cref="PlaceholderRenderer"/>) at most once per second instead
/// of a black or frozen image; real frames resume (as a keyframe) on the first non-black capture.
/// v1.18 (docs/04 §5.3): box / JPEG range / fps / byte budget follow the effective level of <see cref="Quality"/>
/// (<see cref="RemoteQualityProfile"/>; level 0 = the constants below), re-read every frame.
/// </summary>
public sealed class ScreenCapturer : IDisposable
{
    public const int Width = 1920;
    public const int Height = 1080;
    public const int FrameIntervalMs = 33; // v1.22: 30 fps (trước 50 ms = 20 fps) – hình mượt hơn
    // v1.8.5: chữ phải đọc được – chất lượng JPEG 70–85 (trước 30–65 làm chữ nhòe ở 1080p). Màn hình nhiều chữ đổi liên
    // tục thì giảm fps (ngân sách byte) thay vì giảm độ nét; màn hình đứng yên gần như không tốn (bỏ khung trùng).
    public const int InitialQuality = 80;
    public const int MinQuality = 70;
    public const int MaxQuality = 85;
    public const int HighWaterBytes = 360 * 1024;
    public const int LowWaterBytes = 180 * 1024;

    /// <summary>v1.8.5: byte budget per second (≈ 20 Mbps, was 12) – over it the loop waits for the next second.</summary>
    public const int MaxBytesPerSecond = 4096 * 1024; // v1.22: ≈ 33 Mbps cho 30 fps 1080p

    /// <summary>
    /// v1.8.5: the capture already has the output size → encode it directly (no resampling blur). Also true when the
    /// output is the screen trimmed to even sizes by <see cref="FitSize(Size, Size)"/> (e.g. 1365×767 → 1364×766):
    /// the capture then takes the top-left output-sized area (drops ≤ 1 px row/column) instead of a blurry
    /// bilinear redraw of an almost identical size.
    /// </summary>
    public static bool IsNativeSize(Size output, Size screen)
        => output.Width > 0 && output.Height > 0
           && output.Width <= screen.Width && screen.Width - output.Width <= 1
           && output.Height <= screen.Height && screen.Height - output.Height <= 1;

    /// <summary>
    /// v1.8.3: how long to wait before the next capture so the last second stays under <see cref="MaxBytesPerSecond"/>.
    /// <paramref name="windowBytes"/> = bytes sent since <paramref name="windowStartMs"/>; 0 = no extra wait.
    /// </summary>
    public static int BudgetWaitMs(long windowBytes, long windowStartMs, long nowMs)
        => BudgetWaitMs(windowBytes, windowStartMs, nowMs, MaxBytesPerSecond);

    /// <summary>v1.18: <see cref="BudgetWaitMs(long,long,long)"/> with the byte budget of the current level.</summary>
    public static int BudgetWaitMs(long windowBytes, long windowStartMs, long nowMs, int maxBytesPerSecond)
    {
        long elapsed = nowMs - windowStartMs;
        if (elapsed >= 1000 || windowBytes < maxBytesPerSecond)
        {
            return 0;
        }

        return (int)(1000 - elapsed);
    }

    private readonly object _gate = new();
    private Thread? _thread;
    private RunToken? _run;

    /// <summary>Per-loop stop flag: an old loop that has not exited yet can never be revived by a later Start().</summary>
    private sealed class RunToken
    {
        public volatile bool Running = true;
    }

    public bool IsRunning => _run?.Running == true;

    /// <summary>v1.18: quality governor (Server REMOTE_QUALITY + local write-time feedback). Reset by each new loop.</summary>
    public RemoteQualityGovernor Quality { get; } = new();

    /// <summary>
    /// v1.18: called on the CAPTURE thread (≤ 1 / s, last state wins) when the effective level or the frame size
    /// changed. Must not block or touch UI (the controller only posts REMOTE_INFO). Exceptions are logged, not fatal.
    /// </summary>
    public Action? QualityInfoChanged { get; set; }

    /// <summary>
    /// v1.18: <c>REMOTE_INFO.quality</c> — effective level, its inputs, the frame size it produces for the streamed
    /// display and the level's fps cap. Any thread.
    /// </summary>
    public Net.RemoteQualityInfo QualityInfo()
    {
        RemoteQualityState s = Quality.Snapshot();
        RemoteQualityProfile p = RemoteQualityProfile.For(s.Level);
        Size size = FitSize(CurrentBounds().Size, p.Box);
        return Net.RemoteQualityInfo.From(s, size, p.MaxFps);
    }

    private volatile int _monitorIndex;

    /// <summary>
    /// v1.12 (docs/04 §17): index into <see cref="RemoteMonitors.Current"/> (primary = 0) of the display to stream.
    /// Out of range (display unplugged) → the primary is streamed. Read by the capture loop every frame.
    /// </summary>
    public int MonitorIndex
    {
        get => _monitorIndex;
        set => _monitorIndex = Math.Max(0, value);
    }

    /// <summary>Bounds of the display currently streamed (virtual-desktop pixels).</summary>
    public Rectangle CurrentBounds()
    {
        List<MonitorInfo> monitors = RemoteMonitors.Current();
        return monitors[RemoteMonitors.Resolve(_monitorIndex, monitors.Count)].Bounds;
    }

    /// <summary>
    /// Starts capturing; ignored when already running. Refused (returns false) while the thread of a previous
    /// session is still alive (e.g. blocked in a socket write) — two capture loops must never run at once.
    /// </summary>
    public bool Start(Func<ReadOnlyMemory<byte>, bool> sink, string reason)
    {
        ArgumentNullException.ThrowIfNull(sink);
        lock (_gate)
        {
            if (_run is { Running: true })
            {
                return true;
            }

            if (_thread is { IsAlive: true } old && old != Thread.CurrentThread && !old.Join(TimeSpan.FromSeconds(2)))
            {
                Log.Warn($"Screen capture not started ({reason}): previous capture thread is still running");
                return false;
            }

            var run = new RunToken();
            _run = run;
            Quality.BeginSession(Environment.TickCount64); // v1.18: new session → local level 0, maybe remembered server level
            _thread = new Thread(() => Run(sink, run)) { IsBackground = true, Name = "ScreenCapturer", Priority = ThreadPriority.BelowNormal };
            _thread.Start();
            Log.Info($"Screen capture started ({reason})");
            return true;
        }
    }

    public void Stop(string reason)
    {
        Thread? thread;
        lock (_gate)
        {
            if (_run is not { Running: true } run)
            {
                return;
            }

            run.Running = false;
            thread = _thread; // kept: Start() checks it is gone before starting a new loop
        }

        if (thread != null && thread != Thread.CurrentThread)
        {
            thread.Join(TimeSpan.FromSeconds(2));
        }

        Log.Info($"Screen capture stopped ({reason})");
    }

    public void Dispose() => Stop("dispose");

    /// <summary>Adaptive JPEG quality: &gt; 80 KB → −5 (min 35), &lt; 40 KB → +5 (max 60).</summary>
    public static int AdaptQuality(int quality, int frameBytes)
        => AdaptQuality(quality, frameBytes, MinQuality, MaxQuality, HighWaterBytes, LowWaterBytes);

    /// <summary>v1.18: adaptive JPEG quality inside the level's range, water marks scaled to the frame area.</summary>
    public static int AdaptQuality(int quality, int frameBytes, RemoteQualityProfile profile, Size frame)
        => AdaptQuality(quality, frameBytes, profile.MinQuality, profile.MaxQuality,
            profile.HighWaterBytes(frame), profile.LowWaterBytes(frame));

    private static int AdaptQuality(int quality, int frameBytes, int minQuality, int maxQuality, int highWater, int lowWater)
    {
        if (frameBytes > highWater)
        {
            return Math.Max(minQuality, quality - 5);
        }

        if (frameBytes < lowWater)
        {
            return Math.Min(maxQuality, quality + 5);
        }

        return quality;
    }

    /// <summary>Capture interval while the screen is unavailable (secure desktop / black): cheaper polling for recovery.</summary>
    public const int UnavailablePollMs = 250;

    /// <summary>Expected capture failures (secure desktop, display change): handled, never counted as a crash.</summary>
    internal static bool IsTransientCaptureError(Exception ex)
        => ex is System.ComponentModel.Win32Exception or ExternalException or ArgumentException or InvalidOperationException;

    /// <summary>Consecutive unexpected (non-transient) capture failures tolerated before the loop gives up.</summary>
    public const int MaxConsecutiveFailures = 5;

    /// <summary>
    /// Thread entry: nothing may escape (an unhandled exception on a background thread terminates the agent, and with
    /// it the fail-safe), and <see cref="RunToken.Running"/> always ends false so a later Start() can restart capture.
    /// </summary>
    private void Run(Func<ReadOnlyMemory<byte>, bool> sink, RunToken run)
    {
        try
        {
            RunCore(sink, run);
        }
        catch (Exception ex)
        {
            Log.Error("Screen capture loop crashed; capture stopped", ex);
        }
        finally
        {
            run.Running = false;
        }
    }

    private void RunCore(Func<ReadOnlyMemory<byte>, bool> sink, RunToken run)
    {
        ImageCodecInfo? jpeg = ImageCodecInfo.GetImageEncoders().FirstOrDefault(c => c.FormatID == ImageFormat.Jpeg.Guid);
        if (jpeg == null)
        {
            Log.Error("No JPEG encoder available; screen capture disabled");
            run.Running = false;
            return;
        }

        // v1.18: the level applied by this loop (level 0 = v1.17 constants); re-read from the governor every frame.
        RemoteQualityGovernor governor = Quality;
        RemoteQualityProfile profile = RemoteQualityProfile.For(0);
        int quality = profile.StartQuality;
        var infoThrottle = new RemoteInfoThrottle();
        Bitmap? full = null;
        Graphics? fullGraphics = null;
        // v1.7: output size follows the screen's aspect ratio (fit inside 1280×720) – a 16:10 / 4:3 screen is no longer
        // stretched to 16:9. Rebuilt when the resolution changes.
        Bitmap scaled = null!;
        Graphics scaledGraphics = null!;
        void EnsureScaled(Size size)
        {
            if (scaled != null && scaled.Width == size.Width && scaled.Height == size.Height)
            {
                return;
            }

            scaledGraphics?.Dispose();
            scaled?.Dispose();
            scaled = new Bitmap(size.Width, size.Height, PixelFormat.Format24bppRgb);
            scaledGraphics = Graphics.FromImage(scaled);
            scaledGraphics.InterpolationMode = InterpolationMode.Bilinear;
            scaledGraphics.PixelOffsetMode = PixelOffsetMode.HighSpeed;
            scaledGraphics.CompositingQuality = CompositingQuality.HighSpeed;
            scaledGraphics.SmoothingMode = SmoothingMode.None;
        }

        Rectangle lastBounds = CurrentBounds();
        EnsureScaled(FitSize(lastBounds.Size, profile.Box));
        using var buffer = new MemoryStream(128 * 1024);
        using var encoderParams = new EncoderParameters(1);

        var stats = Stopwatch.StartNew();
        int sent = 0, dropped = 0;
        var changes = new FrameChangeDetector();
        var availability = new ScreenAvailabilityTracker();
        ScreenState shownLogged = ScreenState.Available;
        long bytesTotal = 0, bytesMax = 0;
        var clock = Stopwatch.StartNew();
        int consecutiveFailures = 0;
        long windowStartMs = 0, windowBytes = 0; // v1.8.3 byte budget window (MaxBytesPerSecond)
        double writeMsTotal = 0; // v1.18: stats – time spent in the sink for real frames
        int writes = 0;

        ImageCodecInfo codec = jpeg;
        int Encode(Bitmap image, int q)
        {
            buffer.SetLength(0);
            using var qualityParam = new EncoderParameter(Encoder.Quality, (long)q);
            encoderParams.Param[0] = qualityParam;
            image.Save(buffer, codec, encoderParams);
            return (int)buffer.Length;
        }

        try
        {
            while (run.Running)
            {
                long frameStart = clock.ElapsedMilliseconds;
                long tick = Environment.TickCount64; // governor clock (monotonic)
                governor.Tick(tick);
                RemoteQualityState q = governor.Snapshot();
                bool levelChanged = q.Level != profile.Level;
                if (levelChanged)
                {
                    // v1.18: new level → its box / start quality / interval / budget from this frame on, as a keyframe
                    int oldLevel = profile.Level;
                    profile = RemoteQualityProfile.For(q.Level);
                    quality = profile.StartQuality;
                    changes.ForceKeyframe();
                    infoThrottle.MarkChanged();
                    Size newSize = FitSize(lastBounds.Size, profile.Box);
                    Log.Info($"Remote quality: level {oldLevel}\u2192{profile.Level} (server {q.ServerLevel}, local {q.LocalLevel}, " +
                             $"{RemoteQualityModes.ToWire(q.Mode)}) {newSize.Width}x{newSize.Height}");
                }

                quality = profile.ClampQuality(quality);
                int frameInterval = profile.FrameIntervalMs;
                try
                {
                    Rectangle bounds = CurrentBounds(); // v1.12: the display chosen by REMOTE_MONITOR
                    if (bounds != lastBounds)
                    {
                        lastBounds = bounds;
                        changes.ForceKeyframe(); // another display (maybe same size): send the next frame at once
                    }

                    Size target = FitSize(bounds.Size, profile.Box);
                    if (scaled.Width != target.Width || scaled.Height != target.Height)
                    {
                        EnsureScaled(target);
                        changes.ForceKeyframe(); // new resolution: send the next frame even if the picture is unchanged
                        infoThrottle.MarkChanged(); // v1.18: REMOTE_INFO.quality carries the frame size
                    }

                    // v1.8.5: màn hình ≤ 1920×1080 (đa số laptop) → nén thẳng ảnh chụp, không vẽ lại qua bộ lọc bilinear
                    // (vẽ cùng kích thước vẫn làm chữ nhòe nửa điểm ảnh). Màn hình lớn hơn mới thu nhỏ. Màn hình lẻ
                    // (1365×767) → chụp thẳng vùng 1364×766 vào khung ra (bỏ ≤ 1 hàng/cột điểm ảnh ở mép).
                    bool native = IsNativeSize(scaled.Size, bounds.Size);
                    if (!native && (full == null || full.Width != bounds.Width || full.Height != bounds.Height))
                    {
                        fullGraphics?.Dispose();
                        full?.Dispose();
                        fullGraphics = null;
                        full = new Bitmap(bounds.Width, bounds.Height, PixelFormat.Format24bppRgb);
                        fullGraphics = Graphics.FromImage(full);
                    }

                    // docs/04 §5: secure desktop / black screen → "unavailable" placeholder instead of black/frozen video.
                    byte[]? luma = null;
                    bool captureFailed = false;
                    Bitmap frame = scaled;
                    InputDesktopKind desktop = ScreenAvailability.ProbeInputDesktop();
                    if (desktop != InputDesktopKind.Secure)
                    {
                        try
                        {
                            if (native)
                            {
                                scaledGraphics.CopyFromScreen(bounds.Left, bounds.Top, 0, 0, scaled.Size, CopyPixelOperation.SourceCopy);
                            }
                            else
                            {
                                fullGraphics!.CopyFromScreen(bounds.Left, bounds.Top, 0, 0, bounds.Size, CopyPixelOperation.SourceCopy);
                                scaledGraphics.DrawImage(full!, new Rectangle(0, 0, scaled.Width, scaled.Height));
                            }

                            luma = FrameChangeDetector.SampleLuma(frame);
                        }
                        catch (Exception ex) when (IsTransientCaptureError(ex))
                        {
                            // e.g. secure desktop (UAC / Ctrl+Alt+Del) — CopyFromScreen fails.
                            Log.Debug("Capture failed: " + ex.Message);
                            captureFailed = true;
                        }
                    }

                    ScreenState observed = ScreenAvailability.Classify(captureFailed,
                        luma != null && ScreenAvailability.IsEffectivelyBlack(luma), desktop);
                    long now = clock.ElapsedMilliseconds;
                    FrameAction action = availability.Observe(observed, now);
                    if (observed != ScreenState.Available)
                    {
                        frameInterval = UnavailablePollMs; // poll slower until the screen comes back
                    }

                    if (availability.Shown != shownLogged)
                    {
                        Log.Info(availability.Shown == ScreenState.Available
                            ? "Screen available again: real frames resumed"
                            : $"Screen unavailable ({availability.Shown}): sending placeholder frames");
                        shownLogged = availability.Shown;
                    }

                    if (action == FrameAction.Skip)
                    {
                        goto pace;
                    }

                    if (action == FrameAction.SendPlaceholder)
                    {
                        PlaceholderRenderer.Render(scaled, availability.Shown, DateTime.Now);
                        int placeholderLength = Encode(scaled, quality);
                        if (sink(new ReadOnlyMemory<byte>(buffer.GetBuffer(), 0, placeholderLength)))
                        {
                            availability.MarkPlaceholderSent(now);
                            sent++;
                        }
                        else
                        {
                            dropped++;
                        }

                        consecutiveFailures = 0;
                        goto pace;
                    }

                    if (availability.TakeRecovered())
                    {
                        changes.ForceKeyframe(); // replace the placeholder at once, even if the screen equals the last real frame
                    }

                    // Screen unchanged → skip JPEG encode + send (keyframe every 1 s keeps the viewer alive)
                    if (!changes.ShouldSend(luma!, now))
                    {
                        goto pace;
                    }

                    int length = Encode(frame, quality);
                    long writeStart = Stopwatch.GetTimestamp();
                    bool written = sink(new ReadOnlyMemory<byte>(buffer.GetBuffer(), 0, length));
                    double writeMs = Stopwatch.GetElapsedTime(writeStart).TotalMilliseconds;
                    if (written)
                    {
                        governor.RecordSent(length, writeMs, Environment.TickCount64);
                        writeMsTotal += writeMs;
                        writes++;
                        sent++;
                        changes.MarkSent(luma!, now);
                        bytesTotal += length;
                        bytesMax = Math.Max(bytesMax, length);
                        windowBytes += length;
                    }
                    else
                    {
                        governor.RecordDropped(Environment.TickCount64);
                        dropped++;
                    }

                    quality = AdaptQuality(quality, length, profile, target);
                    consecutiveFailures = 0;
                }
                catch (Exception ex) when (IsTransientCaptureError(ex))
                {
                    Log.Debug("Capture setup failed: " + ex.Message);
                    Thread.Sleep(250);
                }
                catch (Exception ex)
                {
                    // Unexpected (e.g. GDI+ OutOfMemoryException): drop the cached full-size bitmap, back off, retry;
                    // give up after a few in a row (Run() logs and resets Running).
                    if (++consecutiveFailures >= MaxConsecutiveFailures)
                    {
                        throw;
                    }

                    Log.Warn($"Capture error ({consecutiveFailures}/{MaxConsecutiveFailures}), backing off", ex);
                    fullGraphics?.Dispose();
                    full?.Dispose();
                    fullGraphics = null;
                    full = null;
                    Thread.Sleep(1000);
                }

            pace:
                if (infoThrottle.TryTake(Environment.TickCount64))
                {
                    NotifyQualityInfo();
                }

                if (stats.ElapsedMilliseconds >= 5000)
                {
                    double secs = stats.Elapsed.TotalSeconds;
                    Log.Info(string.Format(System.Globalization.CultureInfo.InvariantCulture,
                        "Capture stats: {0:0.0} fps sent, {1} dropped, {5} unchanged skipped, avg {2:0.0} KB, max {3:0.0} KB, quality {4}, level {6}, write avg {7:0.0} ms",
                        sent / secs, dropped, sent == 0 ? 0 : bytesTotal / 1024.0 / sent, bytesMax / 1024.0, quality, changes.Skipped,
                        profile.Level, writes == 0 ? 0 : writeMsTotal / writes));
                    writeMsTotal = 0;
                    writes = 0;
                    sent = dropped = 0;
                    changes.ResetCounters();
                    bytesTotal = bytesMax = 0;
                    stats.Restart();
                }

                int wait = frameInterval - (int)(clock.ElapsedMilliseconds - frameStart);
                long nowPace = clock.ElapsedMilliseconds;
                if (nowPace - windowStartMs >= 1000)
                {
                    windowStartMs = nowPace; // new 1 s window for the byte budget
                    windowBytes = 0;
                }

                // v1.8.3: budget used up → sleep until this second ends (the next tick then opens a new window)
                wait = Math.Max(wait, BudgetWaitMs(windowBytes, windowStartMs, nowPace, profile.MaxBytesPerSecond));

                if (wait > 0)
                {
                    Thread.Sleep(wait);
                }
            }
        }
        finally
        {
            fullGraphics?.Dispose();
            full?.Dispose();
            scaledGraphics?.Dispose();
            scaled?.Dispose();
        }
    }

    /// <summary>
    /// Pure (unit-tested): largest even-sized frame with the screen's aspect ratio that fits in
    /// <see cref="Width"/>×<see cref="Height"/>; never upscales (a 1024×768 screen stays 1024×768).
    /// </summary>
    public static Size FitSize(Size screen) => FitSize(screen, new Size(Width, Height));

    /// <summary>
    /// v1.18: <see cref="FitSize(Size)"/> inside <paramref name="box"/> (the level's "khung tối đa"): same aspect ratio,
    /// never upscaled, even sizes. Invalid screen → the box.
    /// </summary>
    public static Size FitSize(Size screen, Size box)
    {
        if (screen.Width <= 0 || screen.Height <= 0)
        {
            return box;
        }

        double scale = Math.Min(1.0, Math.Min((double)box.Width / screen.Width, (double)box.Height / screen.Height));
        int w = Math.Max(2, (int)Math.Round(screen.Width * scale) & ~1);
        int h = Math.Max(2, (int)Math.Round(screen.Height * scale) & ~1);
        return new Size(Math.Min(w, box.Width), Math.Min(h, box.Height));
    }

    /// <summary>Capture thread: REMOTE_INFO.quality callback; never lets an exception reach the loop.</summary>
    private void NotifyQualityInfo()
    {
        try
        {
            QualityInfoChanged?.Invoke();
        }
        catch (Exception ex)
        {
            Log.Warn("REMOTE_INFO quality notification failed", ex);
        }
    }
}
