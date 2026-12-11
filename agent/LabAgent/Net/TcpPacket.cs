using System.Buffers.Binary;

namespace LabAgent.Net;

/// <summary>Malformed frame (bad magic / length out of range): the connection must be closed.</summary>
public sealed class ProtocolViolationException : IOException
{
    public ProtocolViolationException(string message) : base(message)
    {
    }
}

/// <summary>One frame of the custom TCP protocol (docs/01 §1): 8-byte Big-Endian header + payload.</summary>
public readonly record struct TcpPacket(ushort Opcode, byte[] Payload)
{
    public const ushort Magic = 0x4C4D;
    public const int HeaderSize = 8;

    /// <summary>TCP_MAX_PAYLOAD_BYTES = 8 MB (docs/01 §1).</summary>
    public const int MaxPayloadBytes = 8 * 1024 * 1024;

    /// <summary>Header + payload in one array, so a single write under the socket lock emits the whole frame.</summary>
    public static byte[] Serialize(ushort opcode, ReadOnlySpan<byte> payload)
    {
        if (payload.Length > MaxPayloadBytes)
        {
            throw new ArgumentOutOfRangeException(nameof(payload), $"Payload {payload.Length} B exceeds {MaxPayloadBytes} B");
        }

        byte[] frame = new byte[HeaderSize + payload.Length];
        BinaryPrimitives.WriteUInt16BigEndian(frame.AsSpan(0, 2), Magic);
        BinaryPrimitives.WriteUInt16BigEndian(frame.AsSpan(2, 2), opcode);
        BinaryPrimitives.WriteUInt32BigEndian(frame.AsSpan(4, 4), (uint)payload.Length);
        payload.CopyTo(frame.AsSpan(HeaderSize));
        return frame;
    }

    public static byte[] Serialize(ushort opcode) => Serialize(opcode, ReadOnlySpan<byte>.Empty);

    /// <summary>
    /// Validates an 8-byte header and returns (opcode, payload length). Throws <see cref="ProtocolViolationException"/>
    /// on a wrong magic or a length outside 0..8 MB — before anything is allocated (Test Vectors 5, 6).
    /// </summary>
    public static (ushort Opcode, int Length) ParseHeader(ReadOnlySpan<byte> header)
    {
        if (header.Length < HeaderSize)
        {
            throw new ArgumentException("Header must be 8 bytes", nameof(header));
        }

        ushort magic = BinaryPrimitives.ReadUInt16BigEndian(header);
        if (magic != Magic)
        {
            throw new ProtocolViolationException($"Bad magic 0x{magic:X4}");
        }

        ushort opcode = BinaryPrimitives.ReadUInt16BigEndian(header[2..]);
        uint length = BinaryPrimitives.ReadUInt32BigEndian(header[4..]);
        if (length > MaxPayloadBytes)
        {
            throw new ProtocolViolationException($"Payload length {length} exceeds {MaxPayloadBytes}");
        }

        return (opcode, (int)length);
    }

    /// <summary>
    /// Reads exactly one frame: 8 header bytes, then exactly N payload bytes (ReadExactly — never assumes one
    /// read returns everything). Throws <see cref="EndOfStreamException"/> when the peer closes.
    /// </summary>
    public static Task<TcpPacket> ReadAsync(Stream stream, CancellationToken ct = default)
        => ReadAsync(stream, null, ct);

    /// <summary>Payload is read in pieces of this size so a long frame reports progress (v1.19).</summary>
    public const int ProgressChunkBytes = 64 * 1024;

    /// <summary>
    /// v1.19: like <see cref="ReadAsync(Stream, CancellationToken)"/>, calling <paramref name="onProgress"/> after every
    /// <see cref="ProgressChunkBytes"/> of payload. A multi-MB frame (START_EXAM with images) over a ≈3 Mbit/s VPN takes
    /// longer than the 9 s dead-connection timeout; liveness measured only on WHOLE frames tore down a healthy connection
    /// mid-frame and the Server re-sent the same frame forever. Bytes still arriving = the Server is alive.
    /// </summary>
    public static async Task<TcpPacket> ReadAsync(Stream stream, Action? onProgress, CancellationToken ct = default)
    {
        byte[] header = new byte[HeaderSize];
        await stream.ReadExactlyAsync(header, ct).ConfigureAwait(false);
        (ushort opcode, int length) = ParseHeader(header);
        if (length == 0)
        {
            return new TcpPacket(opcode, Array.Empty<byte>());
        }

        byte[] payload = new byte[length];
        if (onProgress == null)
        {
            await stream.ReadExactlyAsync(payload, ct).ConfigureAwait(false);
            return new TcpPacket(opcode, payload);
        }

        for (int off = 0; off < length;)
        {
            int n = Math.Min(ProgressChunkBytes, length - off);
            await stream.ReadExactlyAsync(payload.AsMemory(off, n), ct).ConfigureAwait(false);
            off += n;
            onProgress();
        }
        return new TcpPacket(opcode, payload);
    }
}
