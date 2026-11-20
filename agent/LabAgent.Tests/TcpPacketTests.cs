using System.Runtime.CompilerServices;
using System.Text;
using LabAgent.Net;

namespace LabAgent.Tests;

internal static class TestSetup
{
    [ModuleInitializer]
    internal static void Init() => LabAgent.Logging.Log.FileOutputEnabled = false;
}

/// <summary>docs/01 §5 Test Vectors 1–7 (mandatory in Java and C#).</summary>
public class TcpPacketTests
{
    private static readonly byte[] V1Ping = Hex("4C 4D 00 01 00 00 00 00");
    private static readonly byte[] V2Pong = Hex("4C 4D 00 02 00 00 00 00");
    private static readonly byte[] V3Metrics = Hex(
        "4C 4D 00 03 00 00 00 17 7B 22 63 70 75 22 3A 32 35 2E 35 2C 22 72 61 6D 22 3A 36 30 2E 30 7D");
    private static readonly byte[] V4Lock = Hex("4C 4D 00 30 00 00 00 00");
    private static readonly byte[] V5BadMagic = Hex("4C 4E 00 01 00 00 00 00");
    private static readonly byte[] V6TooLong = Hex("4C 4D 00 03 7F FF FF FF");
    private const string MetricsJson = "{\"cpu\":25.5,\"ram\":60.0}";

    [Fact]
    public void Vector1_Ping() => Assert.Equal(V1Ping, TcpPacket.Serialize(Opcodes.Ping));

    [Fact]
    public void Vector2_Pong() => Assert.Equal(V2Pong, TcpPacket.Serialize(Opcodes.Pong));

    [Fact]
    public void Vector3_Metrics()
    {
        byte[] payload = Encoding.UTF8.GetBytes(MetricsJson);
        Assert.Equal(23, payload.Length);
        Assert.Equal(V3Metrics, TcpPacket.Serialize(Opcodes.MetricsReport, payload));
    }

    [Fact]
    public void Vector4_LockMachine() => Assert.Equal(V4Lock, TcpPacket.Serialize(Opcodes.LockMachine));

    [Fact]
    public async Task Vectors1to4_RoundTrip()
    {
        foreach ((byte[] bytes, ushort opcode) in new[] { (V1Ping, Opcodes.Ping), (V2Pong, Opcodes.Pong), (V3Metrics, Opcodes.MetricsReport), (V4Lock, Opcodes.LockMachine) })
        {
            TcpPacket p = await TcpPacket.ReadAsync(new MemoryStream(bytes));
            Assert.Equal(opcode, p.Opcode);
            Assert.Equal(bytes.Length - 8, p.Payload.Length);
        }
    }

    [Fact]
    public async Task Vector5_BadMagic_Throws()
    {
        await Assert.ThrowsAsync<ProtocolViolationException>(() => TcpPacket.ReadAsync(new MemoryStream(V5BadMagic)));
    }

    [Fact]
    public async Task Vector6_LengthOverLimit_ThrowsBeforeReadingPayload()
    {
        // Only the 8 header bytes exist: had the decoder allocated/read the payload it would hit EndOfStream instead.
        var stream = new CountingStream(V6TooLong);
        await Assert.ThrowsAsync<ProtocolViolationException>(() => TcpPacket.ReadAsync(stream));
        Assert.Equal(8, stream.BytesRead);
        Assert.Throws<ProtocolViolationException>(() => TcpPacket.ParseHeader(V6TooLong));
    }

    [Fact]
    public void LengthAtLimit_IsAccepted_AboveIsRejected()
    {
        byte[] header = Hex("4C 4D 00 12 00 80 00 00"); // 8 MB exactly
        Assert.Equal(TcpPacket.MaxPayloadBytes, TcpPacket.ParseHeader(header).Length);
        Assert.Throws<ProtocolViolationException>(() => TcpPacket.ParseHeader(Hex("4C 4D 00 12 00 80 00 01")));
        Assert.Throws<ProtocolViolationException>(() => TcpPacket.ParseHeader(Hex("4C 4D 00 03 FF FF FF FF")));
    }

    [Fact]
    public async Task Vector7_StickyPackets_ThreeFramesInOrder()
    {
        byte[] all = V1Ping.Concat(V3Metrics).Concat(V2Pong).ToArray();
        Assert.Equal(47, all.Length);
        var stream = new MemoryStream(all);

        TcpPacket a = await TcpPacket.ReadAsync(stream);
        TcpPacket b = await TcpPacket.ReadAsync(stream);
        TcpPacket c = await TcpPacket.ReadAsync(stream);

        Assert.Equal(Opcodes.Ping, a.Opcode);
        Assert.Equal(Opcodes.MetricsReport, b.Opcode);
        Assert.Equal(MetricsJson, Encoding.UTF8.GetString(b.Payload));
        Assert.Equal(Opcodes.Pong, c.Opcode);
        await Assert.ThrowsAsync<EndOfStreamException>(() => TcpPacket.ReadAsync(stream));
    }

    [Fact]
    public async Task Vector7_Fragmented_OneByteAtATime()
    {
        var stream = new TrickleStream(V3Metrics);
        TcpPacket p = await TcpPacket.ReadAsync(stream);
        Assert.Equal(Opcodes.MetricsReport, p.Opcode);
        Assert.Equal(MetricsJson, Encoding.UTF8.GetString(p.Payload));
        Assert.True(stream.Reads >= V3Metrics.Length);
    }

    [Fact]
    public async Task ZeroByteOpcodeWithPayload_IsReadFully_StreamStaysInSync()
    {
        byte[] unlockWithJunk = Hex("4C 4D 00 31 00 00 00 03 41 42 43");
        var stream = new MemoryStream(unlockWithJunk.Concat(V1Ping).ToArray());
        TcpPacket first = await TcpPacket.ReadAsync(stream);
        TcpPacket second = await TcpPacket.ReadAsync(stream);
        Assert.Equal(Opcodes.UnlockMachine, first.Opcode);
        Assert.Equal(3, first.Payload.Length);
        Assert.Equal(Opcodes.Ping, second.Opcode);
    }

    [Fact]
    public void OpcodeIsUnsigned_BigEndian()
    {
        byte[] frame = TcpPacket.Serialize(0xFFFE);
        Assert.Equal(0xFF, frame[2]);
        Assert.Equal(0xFE, frame[3]);
        Assert.Equal((ushort)0xFFFE, TcpPacket.ParseHeader(frame).Opcode);
    }

    internal static byte[] Hex(string text)
        => text.Split(' ', StringSplitOptions.RemoveEmptyEntries).Select(h => Convert.ToByte(h, 16)).ToArray();

    /// <summary>Returns at most one byte per read (simulated TCP fragmentation).</summary>
    private sealed class TrickleStream : MemoryStream
    {
        public TrickleStream(byte[] data) : base(data)
        {
        }

        public int Reads { get; private set; }

        public override int Read(byte[] buffer, int offset, int count)
        {
            Reads++;
            return base.Read(buffer, offset, Math.Min(count, 1));
        }

        public override int Read(Span<byte> buffer)
        {
            Reads++;
            return base.Read(buffer[..Math.Min(buffer.Length, 1)]);
        }

        public override ValueTask<int> ReadAsync(Memory<byte> buffer, CancellationToken cancellationToken = default)
        {
            Reads++;
            return base.ReadAsync(buffer[..Math.Min(buffer.Length, 1)], cancellationToken);
        }

        public override Task<int> ReadAsync(byte[] buffer, int offset, int count, CancellationToken cancellationToken)
        {
            Reads++;
            return base.ReadAsync(buffer, offset, Math.Min(count, 1), cancellationToken);
        }
    }

    private sealed class CountingStream : MemoryStream
    {
        public CountingStream(byte[] data) : base(data)
        {
        }

        public long BytesRead => Position;
    }
}
