using System.Buffers.Binary;
using LabAgent.Broadcast;

namespace LabAgent.Tests;

/// <summary>docs/01 §7 reassembly rules (task 4.2 step 4).</summary>
public class FrameAssemblerTests
{
    private static byte[] Datagram(uint frameId, ushort index, ushort count, byte[] chunk, ushort magic = FrameAssembler.Magic)
    {
        byte[] d = new byte[FrameAssembler.HeaderSize + chunk.Length];
        BinaryPrimitives.WriteUInt16BigEndian(d, magic);
        BinaryPrimitives.WriteUInt32BigEndian(d.AsSpan(2), frameId);
        BinaryPrimitives.WriteUInt16BigEndian(d.AsSpan(6), index);
        BinaryPrimitives.WriteUInt16BigEndian(d.AsSpan(8), count);
        chunk.CopyTo(d, FrameAssembler.HeaderSize);
        return d;
    }

    private static byte[][] Split(byte[] frame)
        => frame.Chunk(FrameAssembler.MaxChunkBytes).ToArray();

    private static byte[] RandomFrame(int size, int seed)
    {
        var bytes = new byte[size];
        new Random(seed).NextBytes(bytes);
        return bytes;
    }

    [Fact]
    public void AllChunks_OutOfOrder_ReassemblesExactly()
    {
        byte[] frame = RandomFrame(5000, 1); // ceil(5000/1200) = 5 chunks
        byte[][] chunks = Split(frame);
        Assert.Equal(5, chunks.Length);
        var assembler = new FrameAssembler();

        byte[]? result = null;
        foreach (int i in new[] { 3, 0, 4, 1, 2 })
        {
            Assert.Null(result);
            result = assembler.Accept(Datagram(7, (ushort)i, 5, chunks[i]), 0);
        }

        Assert.Equal(frame, result);
        Assert.False(assembler.IsAssembling);
    }

    [Fact]
    public void SingleChunkFrame_CompletesImmediately()
    {
        var assembler = new FrameAssembler();
        byte[] frame = RandomFrame(900, 2);
        Assert.Equal(frame, assembler.Accept(Datagram(1, 0, 1, frame), 0));
    }

    [Fact]
    public void MissingChunk_NeverCompletes()
    {
        byte[][] chunks = Split(RandomFrame(3000, 3));
        var assembler = new FrameAssembler();
        Assert.Null(assembler.Accept(Datagram(1, 0, 3, chunks[0]), 0));
        Assert.Null(assembler.Accept(Datagram(1, 2, 3, chunks[2]), 10));
        Assert.True(assembler.IsAssembling);
    }

    [Fact]
    public void ChunkOfDifferentFrame_DropsIncompleteFrame_AndAssemblesNewOne()
    {
        byte[][] old = Split(RandomFrame(3000, 4));
        byte[] next = RandomFrame(2000, 5);
        byte[][] nextChunks = Split(next);
        var assembler = new FrameAssembler();

        assembler.Accept(Datagram(10, 0, 3, old[0]), 0);
        assembler.Accept(Datagram(10, 1, 3, old[1]), 0);
        Assert.Null(assembler.Accept(Datagram(11, 0, 2, nextChunks[0]), 5));
        Assert.Equal(next, assembler.Accept(Datagram(11, 1, 2, nextChunks[1]), 6));
        Assert.Equal(1, assembler.DroppedFrames);
    }

    [Fact]
    public void SmallerFrameId_AfterAdminRestart_IsAccepted()
    {
        var assembler = new FrameAssembler();
        byte[] a = RandomFrame(100, 6);
        byte[] b = RandomFrame(100, 7);
        Assert.Equal(a, assembler.Accept(Datagram(5000, 0, 1, a), 0));
        Assert.Equal(b, assembler.Accept(Datagram(0, 0, 1, b), 1)); // ids are never compared by size
    }

    [Fact]
    public void FrameIdWrapAround_IsAccepted()
    {
        var assembler = new FrameAssembler();
        byte[] a = RandomFrame(10, 8);
        Assert.Equal(a, assembler.Accept(Datagram(uint.MaxValue, 0, 1, a), 0));
        Assert.Equal(a, assembler.Accept(Datagram(0, 0, 1, a), 1));
    }

    [Fact]
    public void IncompleteFrameOlderThan500ms_IsDropped()
    {
        byte[][] chunks = Split(RandomFrame(2400, 9));
        var assembler = new FrameAssembler();
        assembler.Accept(Datagram(1, 0, 2, chunks[0]), 0);
        // second chunk arrives 600 ms later: the stale partial frame was dropped, so this cannot complete it
        Assert.Null(assembler.Accept(Datagram(1, 1, 2, chunks[1]), 600));
        Assert.Equal(1, assembler.DroppedFrames);

        assembler.ExpireStale(1200);
        Assert.False(assembler.IsAssembling);
    }

    [Fact]
    public void BadMagic_IndexOutOfRange_ZeroCount_EmptyChunk_AreIgnored()
    {
        var assembler = new FrameAssembler();
        byte[] chunk = { 1, 2, 3 };
        Assert.Null(assembler.Accept(Datagram(1, 0, 1, chunk, magic: 0x4C4D), 0));
        Assert.Null(assembler.Accept(Datagram(1, 1, 1, chunk), 0));
        Assert.Null(assembler.Accept(Datagram(1, 0, 0, chunk), 0));
        Assert.Null(assembler.Accept(Datagram(1, 0, 1, Array.Empty<byte>()), 0));
        Assert.Null(assembler.Accept(new byte[5], 0));
        Assert.False(assembler.IsAssembling);
    }

    [Fact]
    public void DuplicateChunk_IsIgnored()
    {
        byte[] frame = RandomFrame(2400, 10);
        byte[][] chunks = Split(frame);
        var assembler = new FrameAssembler();
        Assert.Null(assembler.Accept(Datagram(3, 0, 2, chunks[0]), 0));
        Assert.Null(assembler.Accept(Datagram(3, 0, 2, chunks[0]), 1));
        Assert.Equal(frame, assembler.Accept(Datagram(3, 1, 2, chunks[1]), 2));
    }

    [Fact]
    public void LateParityOrDuplicateOfCompletedFrame_DoesNotDropNextFrame()
    {
        byte[] first = RandomFrame(2400, 12);
        byte[] second = RandomFrame(2400, 13);
        byte[][] a = Split(first);
        byte[][] b = Split(second);
        var assembler = new FrameAssembler();
        Assert.Null(assembler.Accept(Datagram(7, 0, 2, a[0]), 0));
        Assert.Equal(first, assembler.Accept(Datagram(7, 1, 2, a[1]), 1));

        Assert.Null(assembler.Accept(Datagram(8, 0, 2, b[0]), 2));   // next frame starts

        byte[] lateParity = Datagram(7, 2, 2, new byte[FrameAssembler.MaxChunkBytes]); // parity index = count
        BinaryPrimitives.WriteUInt16BigEndian(lateParity.AsSpan(10), (ushort)a[1].Length);
        Assert.Null(assembler.Accept(lateParity, 3));
        Assert.Null(assembler.Accept(Datagram(7, 1, 2, a[1]), 4));   // duplicate data chunk of frame 7
        Assert.True(assembler.IsAssembling);

        Assert.Equal(second, assembler.Accept(Datagram(8, 1, 2, b[1]), 5));
        Assert.Equal(0, assembler.DroppedFrames);
    }

    [Fact]
    public void Reset_ForgetsPartialFrame()
    {
        byte[][] chunks = Split(RandomFrame(2400, 11));
        var assembler = new FrameAssembler();
        assembler.Accept(Datagram(3, 0, 2, chunks[0]), 0);
        assembler.Reset();
        Assert.False(assembler.IsAssembling);
        Assert.Null(assembler.Accept(Datagram(3, 1, 2, chunks[1]), 1));
    }
}
