using System.Buffers.Binary;
using LabAgent.Broadcast;
using LabAgent.Remote;

namespace LabAgent.Tests;

/// <summary>v1.19 algorithm review fixes: multicast reassembly timeout, quality hold-down, text truncation.</summary>
public class AlgorithmFixesV119Tests
{
    private static byte[] Datagram(uint frameId, ushort index, ushort count, byte[] chunk)
    {
        byte[] d = new byte[FrameAssembler.HeaderSize + chunk.Length];
        BinaryPrimitives.WriteUInt16BigEndian(d, FrameAssembler.Magic);
        BinaryPrimitives.WriteUInt32BigEndian(d.AsSpan(2), frameId);
        BinaryPrimitives.WriteUInt16BigEndian(d.AsSpan(6), index);
        BinaryPrimitives.WriteUInt16BigEndian(d.AsSpan(8), count);
        chunk.CopyTo(d, FrameAssembler.HeaderSize);
        return d;
    }

    private static byte[][] Chunks(int size, int seed, out byte[] frame)
    {
        frame = new byte[size];
        new Random(seed).NextBytes(frame);
        return frame.Chunk(FrameAssembler.MaxChunkBytes).ToArray();
    }

    [Fact]
    public void SlowUnicastFrame_TakingOver500ms_StillCompletes()
    {
        // 150 KB at ~2 Mbit/s: 125 chunks spread over ~600 ms (one every 5 ms) – used to be dropped at 500 ms.
        byte[][] c = Chunks(150_000, 1, out byte[] frame);
        var a = new FrameAssembler();
        byte[]? result = null;
        for (int i = 0; i < c.Length; i++)
        {
            result = a.Accept(Datagram(1, (ushort)i, (ushort)c.Length, c[i]), 1000 + i * 5);
        }
        Assert.NotNull(result);
        Assert.Equal(frame, result);
        Assert.Equal(0, a.DroppedFrames);
    }

    [Fact]
    public void StalledFrame_DroppedOnce_RestOfItIgnored_NextFrameFine()
    {
        byte[][] c = Chunks(5000, 2, out _);
        var a = new FrameAssembler();
        a.Accept(Datagram(1, 0, (ushort)c.Length, c[0]), 0);
        a.Accept(Datagram(1, 1, (ushort)c.Length, c[1]), 10);
        // 600 ms silence, then the rest of frame 1 trickles in: dropped once, never restarted as a doomed assembly
        for (int i = 2; i < c.Length; i++)
        {
            Assert.Null(a.Accept(Datagram(1, (ushort)i, (ushort)c.Length, c[i]), 610 + i));
        }
        Assert.Equal(1, a.DroppedFrames);
        Assert.False(a.IsAssembling);

        byte[][] n = Chunks(3000, 3, out byte[] next);
        byte[]? r = null;
        for (int i = 0; i < n.Length; i++)
        {
            r = a.Accept(Datagram(2, (ushort)i, (ushort)n.Length, n[i]), 700 + i);
        }
        Assert.Equal(next, r);
    }

    [Fact]
    public void LateCopyOfDroppedFrame_DoesNotKillNextFrame()
    {
        byte[][] f1 = Chunks(5000, 4, out _);
        byte[][] f2 = Chunks(5000, 5, out byte[] frame2);
        var a = new FrameAssembler();
        a.Accept(Datagram(1, 0, (ushort)f1.Length, f1[0]), 0);            // frame 1 incomplete
        a.Accept(Datagram(2, 0, (ushort)f2.Length, f2[0]), 5);            // frame 2 starts → drops 1
        a.Accept(Datagram(1, 1, (ushort)f1.Length, f1[1]), 6);            // late unicast copy of 1 → ignored
        byte[]? r = null;
        for (int i = 1; i < f2.Length; i++)
        {
            r = a.Accept(Datagram(2, (ushort)i, (ushort)f2.Length, f2[i]), 7 + i);
        }
        Assert.Equal(frame2, r);
        Assert.Equal(1, a.DroppedFrames);
    }

    [Fact]
    public void TricklingFrame_CappedAtMaxAge()
    {
        byte[][] c = Chunks(150_000, 6, out _);
        var a = new FrameAssembler();
        long t = 0;
        for (int i = 0; i < c.Length && t <= FrameAssembler.FrameMaxAgeMs + 400; i++, t += 400)
        {
            a.Accept(Datagram(9, (ushort)i, (ushort)c.Length, c[i]), t);
        }
        Assert.Equal(1, a.DroppedFrames);
    }

    [Fact]
    public void Governor_FailedLevel_NeedsEightGoodWindows_NoOscillation()
    {
        Assert.Equal(RemoteQualityGovernor.GoodWindowsToStepUp, RemoteQualityGovernor.StepUpWindows(long.MinValue, 0));
        Assert.Equal(RemoteQualityGovernor.GoodWindowsAfterFailure, RemoteQualityGovernor.StepUpWindows(1000, 30_000));
        Assert.Equal(RemoteQualityGovernor.GoodWindowsToStepUp, RemoteQualityGovernor.StepUpWindows(1000, 61_000));

        // Uplink sustains level 1 but not 0: count level changes over 60 s
        var g = new RemoteQualityGovernor();
        g.BeginSession(0);
        int changes = 0, last = 0;
        for (long w = 0; w < 30; w++)
        {
            long t = w * 2000;
            double write = g.LocalLevel == 0 ? 120 : 5; // level 0 is too heavy, level 1 is fine
            for (int i = 0; i < 10; i++)
            {
                g.RecordSent(10_000, write, t + i * 10);
            }
            g.Tick(t + 2000);
            if (g.LocalLevel != last)
            {
                changes++;
                last = g.LocalLevel;
            }
        }
        // was 15 (0→1→0 every 8 s); now a retry of the failed level every ≈ 18 s (8 good windows), like the Server
        Assert.True(changes <= 7, $"{changes} level changes in 60 s");
    }

    [Fact]
    public void PlanText_TruncationNeverSplitsSurrogatePair()
    {
        string text = new string('a', 499) + "😀" + "tail";
        var plan = InputSimulator.PlanText(text);
        // 499 'a' (down+up) and NOT a lone high surrogate
        Assert.Equal(499 * 2, plan.Count);
        string ok = new string('a', 498) + "😀" + "x";
        Assert.Equal(500 * 2, InputSimulator.PlanText(ok).Count);
    }
}

public class TcpProgressV119Tests
{
    [Fact]
    public async Task LongFrame_ReportsProgressPerChunk_AndReadsExactly()
    {
        byte[] payload = new byte[300_000];
        new Random(7).NextBytes(payload);
        byte[] wire = LabAgent.Net.TcpPacket.Serialize(0x0001, payload);
        int calls = 0;
        var p = await LabAgent.Net.TcpPacket.ReadAsync(new MemoryStream(wire), () => calls++);
        Assert.Equal(payload, p.Payload);
        Assert.Equal((300_000 + LabAgent.Net.TcpPacket.ProgressChunkBytes - 1) / LabAgent.Net.TcpPacket.ProgressChunkBytes, calls);
    }
}
