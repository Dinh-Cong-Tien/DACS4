using System.Drawing.Drawing2D;
using System.Drawing.Imaging;
using System.Runtime.InteropServices;
using LabAgent.Logging;

namespace LabAgent.Remote;

/// <summary>Clamped <c>START_THUMBNAILS</c> parameters (docs/01 §3).</summary>
public readonly record struct ThumbnailSettings(int IntervalMs, int Width);

/// <summary>
/// Screen thumbnails for the teacher's monitoring grid (docs/01 §3 <c>START_THUMBNAILS</c>, docs/04 §5.1):
/// every <c>intervalMs</c> the primary screen is captured, scaled to <c>width</c> px (aspect kept), compared with the
/// last sent thumbnail (<see cref="FrameChangeDetector"/>, keyframe at most every 10 s) and, when changed, encoded as
/// JPEG quality 50 (falls back to 35 / 20 when &gt; 64 KB, otherwise skipped) and handed to the sink as one
/// <c>THUMBNAIL_FRAME</c>. Runs on ONE dedicated background thread, independent of <see cref="ScreenCapturer"/>
/// (own Bitmaps / Graphics; both may run at once). A repeated Start only updates the parameters.
/// Secure desktop / capture failure / pure-black screen (debounced) → a same-size "screen unavailable" placeholder
/// thumbnail (<see cref="PlaceholderRenderer"/>, same 64 KB ladder) instead of a black or frozen cell.
/// </summary>
public sealed class ThumbnailCapturer : IDisposable
{
    public const int DefaultIntervalMs = 2000;
    public const int MinIntervalMs = 1000;
    public const int MaxIntervalMs = 10000;
    public const int DefaultWidth = 320;
    public const int MinWidth = 160;
    public const int MaxWidth = 480;
    public const int KeyframeMs = 10000;
    public const int MaxFrameBytes = 64 * 1024;

    /// <summary>JPEG qualities tried in order until the thumbnail fits in <see cref="MaxFrameBytes"/>.</summary>
    public static readonly int[] QualityLadder = { 50, 35, 20 };

    /// <summary>Sink busy (socket write lock held by a remote frame / PING): retry a few times, then wait for the next tick.</summary>
    private const int SendAttempts = 5;
    private const int SendRetryDelayMs = 40;
    private const int ErrorBackoffMs = 5000;

    private readonly object _gate = new();
    private Thread? _thread;
    private RunToken? _run;

    /// <summary>Per-loop state: an old loop that has not exited yet can never be revived by a later Start().</summary>
    private sealed class RunToken
    {
        public volatile bool Running = true;
        public volatile int IntervalMs;
        public volatile int Width;
        private readonly object _sync = new();
        private bool _signaled;

        /// <summary>Wakes <see cref="WaitFor"/> early (Stop / parameter change). Managed only: nothing to dispose.</summary>
        public void Wake()
        {
            lock (_sync)
            {
                _signaled = true;
                Monitor.PulseAll(_sync);
            }
        }

        public void WaitFor(int ms)
        {
            lock (_sync)
            {
                if (Running && !_signaled)
                {
                    Monitor.Wait(_sync, ms);
                }

                _signaled = false;
            }
        }
    }

    public bool IsRunning => _run?.Running == true;

    /// <summary>Current (clamped) parameters, or null when stopped.</summary>
    public ThumbnailSettings? Current => _run is { Running: true } r ? new ThumbnailSettings(r.IntervalMs, r.Width) : null;

    /// <summary>Clamps raw <c>START_THUMBNAILS</c> values (missing → defaults): interval 1000–10000 ms, width 160–480 px.</summary>
    public static ThumbnailSettings Clamp(int? intervalMs, int? width)
        => new(Math.Clamp(intervalMs ?? DefaultIntervalMs, MinIntervalMs, MaxIntervalMs),
               Math.Clamp(width ?? DefaultWidth, MinWidth, MaxWidth));

    /// <summary>Thumbnail size for a screen: the given width, height by the screen's aspect ratio (at least 1 px).</summary>
    public static Size ScaledSize(Size screen, int width)
    {
        if (screen.Width <= 0 || screen.Height <= 0)
        {
            return new Size(width, Math.Max(1, width * 9 / 16));
        }

        return new Size(width, Math.Max(1, (int)Math.Round((double)screen.Height * width / screen.Width)));
    }

    /// <summary>
    /// Size-limit fallback (pure, unit-tested): <paramref name="encode"/> encodes at the given quality and returns the
    /// byte count. Returns the first quality of <see cref="QualityLadder"/> whose result is ≤ <see cref="MaxFrameBytes"/>
    /// (the encoder's output then holds that image), or -1 when even the lowest quality is too big (skip the image).
    /// </summary>
    public static int EncodeWithinLimit(Func<int, int> encode)
    {
        ArgumentNullException.ThrowIfNull(encode);
        foreach (int quality in QualityLadder)
        {
            if (encode(quality) <= MaxFrameBytes)
            {
                return quality;
            }
        }

        return -1;
    }

    /// <summary>
    /// Starts sending thumbnails, or — when already running — only updates interval/width (idempotent, docs/01 §3).
    /// Refused (returns false) while the thread of a previous session is still alive (e.g. blocked in a socket write).
    /// </summary>
    public bool Start(ThumbnailSettings settings, Func<ReadOnlyMemory<byte>, bool> sink, string reason)
    {
        ArgumentNullException.ThrowIfNull(sink);
        lock (_gate)
        {
            if (_run is { Running: true } current)
            {
                if (current.IntervalMs != settings.IntervalMs || current.Width != settings.Width)
                {
                    current.IntervalMs = settings.IntervalMs;
                    current.Width = settings.Width;
                    current.Wake(); // apply now instead of after the old (up to 10 s) interval
                    Log.Info($"Thumbnails updated ({reason}): every {settings.IntervalMs} ms, width {settings.Width}");
                }

                return true;
            }

            if (_thread is { IsAlive: true } old && old != Thread.CurrentThread && !old.Join(TimeSpan.FromSeconds(2)))
            {
                Log.Warn($"Thumbnails not started ({reason}): previous thumbnail thread is still running");
                return false;
            }

            var run = new RunToken { IntervalMs = settings.IntervalMs, Width = settings.Width };
            _run = run;
            _thread = new Thread(() => Run(sink, run)) { IsBackground = true, Name = "ThumbnailCapturer", Priority = ThreadPriority.BelowNormal };
            _thread.Start();
            Log.Info($"Thumbnails started ({reason}): every {settings.IntervalMs} ms, width {settings.Width}");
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
            run.Wake();
            thread = _thread; // kept: Start() checks it is gone before starting a new loop
        }

        if (thread != null && thread != Thread.CurrentThread)
        {
            thread.Join(TimeSpan.FromSeconds(2));
        }

        Log.Info($"Thumbnails stopped ({reason})");
    }

    public void Dispose() => Stop("dispose");

    /// <summary>Thread entry: nothing may escape (an unhandled exception would terminate the agent and its fail-safe).</summary>
    private static void Run(Func<ReadOnlyMemory<byte>, bool> sink, RunToken run)
    {
        try
        {
            RunCore(sink, run);
        }
        catch (Exception ex)
        {
            Log.Error("Thumbnail loop crashed; thumbnails stopped", ex);
        }
        finally
        {
            run.Running = false;
        }
    }

    private static void RunCore(Func<ReadOnlyMemory<byte>, bool> sink, RunToken run)
    {
        ImageCodecInfo? jpeg = ImageCodecInfo.GetImageEncoders().FirstOrDefault(c => c.FormatID == ImageFormat.Jpeg.Guid);
        if (jpeg == null)
        {
            Log.Error("No JPEG encoder available; thumbnails disabled");
            return;
        }

        Bitmap? full = null;
        Graphics? fullGraphics = null;
        Bitmap? thumb = null;
        Graphics? thumbGraphics = null;
        using var buffer = new MemoryStream(MaxFrameBytes);
        using var encoderParams = new EncoderParameters(1);
        var changes = new FrameChangeDetector(KeyframeMs);
        var clock = System.Diagnostics.Stopwatch.StartNew();
        int consecutiveFailures = 0;
        var availability = new ScreenAvailabilityTracker();
        ScreenState shownLogged = ScreenState.Available;
        ImageCodecInfo codec = jpeg;

        // JPEG within the 64 KB cap (quality ladder); returns the quality used or -1 (buffer holds the image).
        int EncodeThumb(Bitmap image) => EncodeWithinLimit(q =>
        {
            buffer.SetLength(0);
            using var qualityParam = new EncoderParameter(Encoder.Quality, (long)q);
            encoderParams.Param[0] = qualityParam;
            image.Save(buffer, codec, encoderParams);
            return (int)buffer.Length;
        });

        try
        {
            while (run.Running)
            {
                long tickStart = clock.ElapsedMilliseconds;
                int wait = run.IntervalMs;
                try
                {
                    Rectangle bounds = Screen.PrimaryScreen?.Bounds ?? new Rectangle(0, 0, 1920, 1080);
                    if (full == null || full.Width != bounds.Width || full.Height != bounds.Height)
                    {
                        fullGraphics?.Dispose();
                        full?.Dispose();
                        fullGraphics = null;
                        full = new Bitmap(bounds.Width, bounds.Height, PixelFormat.Format24bppRgb);
                        fullGraphics = Graphics.FromImage(full);
                    }

                    Size size = ScaledSize(bounds.Size, run.Width);
                    if (thumb == null || thumb.Size != size)
                    {
                        thumbGraphics?.Dispose();
                        thumb?.Dispose();
                        thumbGraphics = null;
                        thumb = new Bitmap(size.Width, size.Height, PixelFormat.Format24bppRgb);
                        thumbGraphics = Graphics.FromImage(thumb);
                        thumbGraphics.InterpolationMode = InterpolationMode.HighQualityBilinear; // 1 frame / 2 s: quality over speed
                        thumbGraphics.PixelOffsetMode = PixelOffsetMode.Half;
                        thumbGraphics.CompositingQuality = CompositingQuality.HighSpeed;
                        changes = new FrameChangeDetector(KeyframeMs); // new size → send the next image unconditionally
                    }

                    // docs/04 §5.1: secure desktop / black screen → "unavailable" placeholder thumbnail.
                    byte[]? luma = null;
                    bool captureFailed = false;
                    InputDesktopKind desktop = ScreenAvailability.ProbeInputDesktop();
                    if (desktop != InputDesktopKind.Secure)
                    {
                        try
                        {
                            fullGraphics!.CopyFromScreen(bounds.Left, bounds.Top, 0, 0, bounds.Size, CopyPixelOperation.SourceCopy);
                            thumbGraphics!.DrawImage(full, new Rectangle(0, 0, size.Width, size.Height));
                            luma = FrameChangeDetector.SampleLuma(thumb);
                        }
                        catch (Exception ex) when (ScreenCapturer.IsTransientCaptureError(ex))
                        {
                            // e.g. secure desktop (UAC / Ctrl+Alt+Del) — CopyFromScreen fails.
                            Log.Debug("Thumbnail capture failed: " + ex.Message);
                            captureFailed = true;
                        }
                    }

                    ScreenState observed = ScreenAvailability.Classify(captureFailed, luma != null && ScreenAvailability.IsEffectivelyBlack(luma), desktop);
                    long now = clock.ElapsedMilliseconds;
                    FrameAction action = availability.Observe(observed, now);
                    if (availability.Shown != shownLogged)
                    {
                        Log.Info(availability.Shown == ScreenState.Available
                            ? "Thumbnails: screen available again"
                            : $"Thumbnails: screen unavailable ({availability.Shown}), sending placeholder");
                        shownLogged = availability.Shown;
                    }

                    if (action == FrameAction.SendPlaceholder)
                    {
                        PlaceholderRenderer.Render(thumb, availability.Shown, DateTime.Now);
                        if (EncodeThumb(thumb) >= 0
                            && TrySend(sink, new ReadOnlyMemory<byte>(buffer.GetBuffer(), 0, (int)buffer.Length), run))
                        {
                            availability.MarkPlaceholderSent(now);
                        }
                    }
                    else if (action == FrameAction.SendCapture)
                    {
                        if (availability.TakeRecovered())
                        {
                            changes.ForceKeyframe(); // replace the placeholder at once
                        }

                        if (changes.ShouldSend(luma!, now))
                        {
                            int quality = EncodeThumb(thumb);
                            if (quality < 0)
                            {
                                Log.Debug($"Thumbnail skipped: {buffer.Length} B > {MaxFrameBytes} B even at the lowest quality");
                            }
                            else if (TrySend(sink, new ReadOnlyMemory<byte>(buffer.GetBuffer(), 0, (int)buffer.Length), run))
                            {
                                changes.MarkSent(luma!, now);
                            }
                        }
                    }

                    consecutiveFailures = 0;
                }
                catch (Exception ex) when (ScreenCapturer.IsTransientCaptureError(ex))
                {
                    Log.Debug("Thumbnail capture setup failed: " + ex.Message);
                }
                catch (Exception ex)
                {
                    // Unexpected (e.g. GDI+ OutOfMemoryException): drop the cached bitmaps and back off. Never gives up —
                    // the server only re-sends START_THUMBNAILS after a reconnect.
                    consecutiveFailures++;
                    if (consecutiveFailures == 1 || consecutiveFailures % 10 == 0)
                    {
                        Log.Warn($"Thumbnail capture error (#{consecutiveFailures}), backing off", ex);
                    }

                    thumbGraphics?.Dispose();
                    thumb?.Dispose();
                    fullGraphics?.Dispose();
                    full?.Dispose();
                    thumbGraphics = null;
                    thumb = null;
                    fullGraphics = null;
                    full = null;
                    wait = Math.Max(wait, ErrorBackoffMs);
                }

                int remaining = wait - (int)(clock.ElapsedMilliseconds - tickStart);
                if (remaining > 0 && run.Running)
                {
                    run.WaitFor(remaining); // Stop() / a parameter change wakes the loop early
                }
            }
        }
        finally
        {
            thumbGraphics?.Dispose();
            thumb?.Dispose();
            fullGraphics?.Dispose();
            full?.Dispose();
        }
    }

    /// <summary>The sink never blocks on the write lock; a busy lock (remote frame in flight) is retried briefly.</summary>
    private static bool TrySend(Func<ReadOnlyMemory<byte>, bool> sink, ReadOnlyMemory<byte> frame, RunToken run)
    {
        for (int attempt = 0; attempt < SendAttempts && run.Running; attempt++)
        {
            if (sink(frame))
            {
                return true;
            }

            Thread.Sleep(SendRetryDelayMs);
        }

        return false;
    }
}
