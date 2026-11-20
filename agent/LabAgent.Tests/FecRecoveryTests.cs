using System.Buffers.Binary;
using LabAgent.Broadcast;

namespace LabAgent.Tests;

/// <summary>docs/01 §7.1 – XOR parity FEC (mirror of admin-app/electron/chunker.ts).</summary>
public class FecRecoveryTests
{
    private const int G = FrameAssembler.FecGroup;

    private static byte[] Header(uint id, int index, int count, int reserved, ReadOnlySpan<byte> body)
    {
        byte[] d = new byte[FrameAssembler.HeaderSize + body.Length];
        BinaryPrimitives.WriteUInt16BigEndian(d, FrameAssembler.Magic);
        BinaryPrimitives.WriteUInt32BigEndian(d.AsSpan(2), id);
        BinaryPrimitives.WriteUInt16BigEndian(d.AsSpan(6), (ushort)index);
        BinaryPrimitives.WriteUInt16BigEndian(d.AsSpan(8), (ushort)count);
        BinaryPrimitives.WriteUInt16BigEndian(d.AsSpan(10), (ushort)reserved);
        body.CopyTo(d.AsSpan(FrameAssembler.HeaderSize));
        return d;
    }

    /// <summary>Same layout as the Electron sender: data chunks with the group's parity right after each group.</summary>
    private static List<byte[]> SplitWithFec(uint id, byte[] frame)
    {
        int count = (frame.Length + 1199) / 1200;
        int lastLen = frame.Length - (count - 1) * 1200;
        var outList = new List<byte[]>();
        byte[]? parity = null;
        int parityLen = 0;
        for (int i = 0; i < count; i++)
        {
            ReadOnlySpan<byte> data = frame.AsSpan(i * 1200, Math.Min(1200, frame.Length - i * 1200));
            outList.Add(Header(id, i, count, 0, data));
            parity ??= new byte[1200];
            for (int k = 0; k < data.Length; k++) parity[k] ^= data[k];
            parityLen = Math.Max(parityLen, data.Length);
            if ((i + 1) % G == 0 || i == count - 1)
            {
                outList.Add(Header(id, count + i / G, count, lastLen, parity.AsSpan(0, parityLen)));
                parity = null;
                parityLen = 0;
            }
        }
        return outList;
    }

    private static byte[] Frame(int size, int seed)
    {
        var b = new byte[size];
        new Random(seed).NextBytes(b);
        return b;
    }

    private static bool IsParity(byte[] d)
        => BinaryPrimitives.ReadUInt16BigEndian(d.AsSpan(6)) >= BinaryPrimitives.ReadUInt16BigEndian(d.AsSpan(8));

    private static int Index(byte[] d) => BinaryPrimitives.ReadUInt16BigEndian(d.AsSpan(6));

    [Theory]
    [InlineData(20_000, 0)]   // first chunk
    [InlineData(20_000, 9)]   // middle group
    [InlineData(20_000, 16)]  // LAST (short) chunk — length comes from Reserved
    [InlineData(900, 0)]      // single-chunk frame: parity is a full copy
    public void OneLostChunkPerGroup_IsRecovered(int size, int lost)
    {
        byte[] frame = Frame(size, size + lost);
        var a = new FrameAssembler();
        byte[]? result = null;
        foreach (byte[] d in SplitWithFec(1, frame))
        {
            if (!IsParity(d) && Index(d) == lost) continue; // simulated packet loss
            result ??= a.Accept(d, 0);
        }
        Assert.Equal(frame, result);
        Assert.Equal(1, a.RecoveredChunks);
    }

    [Fact]
    public void OneLostChunkInEveryGroup_StillRecovered()
    {
        byte[] frame = Frame(30_000, 5); // 25 chunks, 4 groups
        var a = new FrameAssembler();
        byte[]? result = null;
        foreach (byte[] d in SplitWithFec(2, frame))
        {
            if (!IsParity(d) && Index(d) % G == 0) continue; // 0, 8, 16, 24 (nhóm cuối chỉ có 1 mảnh)
            result ??= a.Accept(d, 0);
        }
        Assert.Equal(frame, result);
        Assert.Equal(4, a.RecoveredChunks);
    }

    [Fact]
    public void TwoLostInSameGroup_FrameDropped()
    {
        byte[] frame = Frame(20_000, 6);
        var a = new FrameAssembler();
        byte[]? result = null;
        foreach (byte[] d in SplitWithFec(3, frame))
        {
            if (!IsParity(d) && (Index(d) == 1 || Index(d) == 2)) continue;
            result ??= a.Accept(d, 0);
        }
        Assert.Null(result);
        Assert.True(a.IsAssembling);
    }

    [Fact]
    public void LateParityOfCompletedFrame_DoesNotCountAsDrop()
    {
        byte[] frame = Frame(5000, 7);
        var a = new FrameAssembler();
        List<byte[]> dgs = SplitWithFec(4, frame);
        byte[]? result = null;
        foreach (byte[] d in dgs) result ??= a.Accept(d, 0); // parity arrives after the last data chunk
        Assert.Equal(frame, result);
        Assert.False(a.IsAssembling);
        foreach (byte[] d in SplitWithFec(5, Frame(3000, 8))) a.Accept(d, 10);
        Assert.Equal(0, a.DroppedFrames);
    }

    [Fact]
    public void LegacySenderWithoutParity_StillWorks()
    {
        byte[] frame = Frame(5000, 9);
        var a = new FrameAssembler();
        byte[]? result = null;
        foreach (byte[] d in SplitWithFec(6, frame).Where(d => !IsParity(d))) result ??= a.Accept(d, 0);
        Assert.Equal(frame, result);
    }
}
