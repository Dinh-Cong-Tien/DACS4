using System.Text.Json.Serialization;

namespace LabAgent.Broadcast;

/// <summary>
/// v1.7 <c>METRICS_REPORT.broadcast</c> (docs/01 §3): how well this machine receives the multicast lecture, so the
/// teacher sees at once which students get no picture (wrong NIC / Wi-Fi / firewall) instead of discovering it later.
/// <c>state</c> ∈ <c>OK</c>, <c>DEGRADED</c> (≥ 20 % of frames lost), <c>NO_SIGNAL</c> (no frame for ≥ 5 s or never).
/// </summary>
public sealed record BroadcastRxDto(
    [property: JsonPropertyName("fps")] double Fps,
    [property: JsonPropertyName("lossPercent")] double LossPercent,
    [property: JsonPropertyName("lastFrameAgeMs")] long? LastFrameAgeMs,
    [property: JsonPropertyName("state")] string State);

/// <summary>
/// Pure, thread-confined sampler (called from the metrics timer every ~2 s): frames shown and frames dropped by the
/// assembler since the previous sample → fps, loss % and a state. Counters may restart (assembler reset on a new
/// BROADCAST_START) – a smaller total is taken as a new baseline, never a negative delta.
/// </summary>
public sealed class BroadcastReception
{
    public const long NoSignalAfterMs = 5000;
    public const double DegradedLossPercent = 20;

    private long _lastSampleMs = -1;
    private long _lastFrames;
    private long _lastDropped;

    /// <param name="active">A broadcast is requested and the receiver runs; false → reset and return null.</param>
    /// <param name="framesTotal">Frames decoded since the receiver started (monotonic counter).</param>
    /// <param name="droppedTotal">Incomplete frames dropped by the assembler (may reset).</param>
    /// <param name="lastFrameMs">Monotonic ms of the last frame, −1 when none yet.</param>
    public BroadcastRxDto? Sample(bool active, long nowMs, long framesTotal, long droppedTotal, long lastFrameMs)
    {
        if (!active)
        {
            _lastSampleMs = -1;
            return null;
        }

        long? age = lastFrameMs < 0 ? null : Math.Max(0, nowMs - lastFrameMs);
        if (_lastSampleMs < 0 || nowMs <= _lastSampleMs)
        {
            _lastSampleMs = nowMs;
            _lastFrames = framesTotal;
            _lastDropped = droppedTotal;
            return new BroadcastRxDto(0, 0, age, age is null or >= NoSignalAfterMs ? "NO_SIGNAL" : "OK");
        }

        long frames = framesTotal >= _lastFrames ? framesTotal - _lastFrames : framesTotal;
        long dropped = droppedTotal >= _lastDropped ? droppedTotal - _lastDropped : droppedTotal;
        double seconds = (nowMs - _lastSampleMs) / 1000.0;
        _lastSampleMs = nowMs;
        _lastFrames = framesTotal;
        _lastDropped = droppedTotal;

        double fps = Math.Round(frames / seconds, 1);
        double loss = frames + dropped == 0 ? 0 : Math.Round(dropped * 100.0 / (frames + dropped), 1);
        string state = age is null or >= NoSignalAfterMs ? "NO_SIGNAL" : loss >= DegradedLossPercent ? "DEGRADED" : "OK";
        return new BroadcastRxDto(fps, loss, age, state);
    }
}
