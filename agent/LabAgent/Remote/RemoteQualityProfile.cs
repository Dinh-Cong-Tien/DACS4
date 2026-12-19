namespace LabAgent.Remote;

/// <summary>v1.18 (docs/04 §5.3): quality mode chosen by the teacher. <c>AUTO</c> = Server level + local governor.</summary>
public enum RemoteQualityMode
{
    Auto,
    High,
    Balanced,
    Low,
}

public static class RemoteQualityModes
{
    /// <summary>Wire name (<c>AUTO|HIGH|BALANCED|LOW</c>).</summary>
    public static string ToWire(RemoteQualityMode mode) => mode switch
    {
        RemoteQualityMode.High => "HIGH",
        RemoteQualityMode.Balanced => "BALANCED",
        RemoteQualityMode.Low => "LOW",
        _ => "AUTO",
    };

    /// <summary>Unknown / missing → <see cref="RemoteQualityMode.Auto"/> (contract §3). Case-insensitive, trimmed.</summary>
    public static RemoteQualityMode Parse(string? value) => value?.Trim().ToUpperInvariant() switch
    {
        "HIGH" => RemoteQualityMode.High,
        "BALANCED" => RemoteQualityMode.Balanced,
        "LOW" => RemoteQualityMode.Low,
        _ => RemoteQualityMode.Auto,
    };
}

/// <summary>
/// v1.18 (docs/04 §5.3): one row of the shared quality-level table (contract §1). Pure. Level 0 = exactly the v1.17
/// behaviour (1920×1080 box, JPEG 70–85 start 80, 50 ms, 2.5 MB/s, high/low water 360 / 180 KB).
/// </summary>
public sealed class RemoteQualityProfile
{
    public const int MinLevel = 0;
    public const int MaxLevel = 4;

    /// <summary>Reference frame of the JPEG high/low water marks (level 0 box).</summary>
    public const int ReferenceArea = 1920 * 1080;
    public const int ReferenceHighWaterBytes = 360 * 1024;
    public const int ReferenceLowWaterBytes = 180 * 1024;
    public const int MinHighWaterBytes = 24 * 1024;
    public const int MinLowWaterBytes = 12 * 1024;

    private static readonly RemoteQualityProfile[] Table =
    {
        new(0, 1920, 1080, 70, 85, 80, 33, 30, 4096 * 1024), // v1.22: 30 fps (trước 20), ngân sách 4 MB/s
        new(1, 1600, 900, 65, 80, 75, 40, 25, 2560 * 1024),
        new(2, 1280, 720, 60, 75, 70, 50, 20, 1536 * 1024),
        new(3, 1024, 576, 50, 65, 60, 66, 15, 800 * 1024),
        new(4, 800, 450, 40, 55, 50, 83, 12, 400 * 1024),
    };

    private RemoteQualityProfile(int level, int boxWidth, int boxHeight, int minQuality, int maxQuality, int startQuality,
        int frameIntervalMs, int maxFps, int maxBytesPerSecond)
    {
        Level = level;
        Box = new Size(boxWidth, boxHeight);
        MinQuality = minQuality;
        MaxQuality = maxQuality;
        StartQuality = startQuality;
        FrameIntervalMs = frameIntervalMs;
        MaxFps = maxFps;
        MaxBytesPerSecond = maxBytesPerSecond;
    }

    public int Level { get; }

    /// <summary>"Khung tối đa": the frame keeps the screen's aspect ratio inside this box, never upscaled.</summary>
    public Size Box { get; }

    public int MinQuality { get; }
    public int MaxQuality { get; }
    public int StartQuality { get; }
    public int FrameIntervalMs { get; }
    public int MaxFps { get; }
    public int MaxBytesPerSecond { get; }

    /// <summary>Level clamped to 0–4.</summary>
    public static int ClampLevel(int level) => Math.Clamp(level, MinLevel, MaxLevel);

    /// <summary>The profile of <paramref name="level"/> (clamped to 0–4). No allocation.</summary>
    public static RemoteQualityProfile For(int level) => Table[ClampLevel(level)];

    /// <summary>JPEG quality kept inside this level's [min, max].</summary>
    public int ClampQuality(int quality) => Math.Clamp(quality, MinQuality, MaxQuality);

    /// <summary>
    /// Adaptive-JPEG high water: 360 KB × frame area / (1920×1080), at least 24 KB. Level 0 keeps the v1.17 value
    /// (360 KB) for every frame size so a good network behaves exactly as before.
    /// </summary>
    public int HighWaterBytes(Size frame) => Scaled(ReferenceHighWaterBytes, MinHighWaterBytes, frame);

    /// <summary>Adaptive-JPEG low water: 180 KB scaled like <see cref="HighWaterBytes"/>, at least 12 KB.</summary>
    public int LowWaterBytes(Size frame) => Scaled(ReferenceLowWaterBytes, MinLowWaterBytes, frame);

    private int Scaled(int reference, int minimum, Size frame)
    {
        if (Level == 0)
        {
            return reference;
        }

        long area = (long)Math.Max(0, frame.Width) * Math.Max(0, frame.Height);
        long value = reference * area / ReferenceArea;
        return (int)Math.Clamp(value, minimum, reference);
    }
}
