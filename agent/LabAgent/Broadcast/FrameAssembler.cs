using System.Buffers.Binary;

namespace LabAgent.Broadcast;

/// <summary>
/// Reassembles multicast JPEG frames from 12-byte-header datagrams (docs/01 §7):
/// <c>[Magic 0x4C42][FrameId u32][ChunkIndex u16][ChunkCount u16][Reserved u16][chunk ≤ 1200 B]</c>.
/// Rules: a chunk of a DIFFERENT FrameId drops the frame being assembled (never compare ids — the Admin App
/// restarts from 0); a frame with no new chunk for 500 ms (or not complete within 3 s) is dropped; bad magic → ignored.
/// v1.19: the 500 ms timeout counts from the LAST chunk received, not the first – on the unicast path (≈1.5–3 Mbit/s per
/// machine, docs/01 §7.2) a 150 KB frame needs &gt; 500 ms just to arrive, so "500 ms since start" dropped every large frame
/// and then restarted a doomed assembly of the same FrameId from its remaining chunks. Chunks of the last few DROPPED
/// FrameIds are ignored (like those of the last completed one), so a late copy of frame N (multicast + unicast both
/// reaching the machine) can no longer drop frame N+1 and restart N, losing both.
///
/// <para><b>FEC – XOR parity recovery (docs/01 §7.1).</b> Datagrams with
/// <c>ChunkCount ≤ ChunkIndex &lt; ChunkCount + ceil(ChunkCount / 8)</c> are parity chunks: parity of group g is the
/// XOR of data chunks [8g, 8g+8) zero-padded to the longest one, and its Reserved field carries the length of the
/// frame's LAST data chunk. If exactly one data chunk of a group is missing and the group's parity has arrived,
/// the missing chunk = parity ⊕ (other chunks of the group). Lengths: every data chunk is 1200 B except the last.
/// Parity / duplicate chunks of the frame that was last completed are ignored (remembered by FrameId), even while
/// the next frame is being assembled (they must not count as a "different FrameId").</para>
///
/// Pure logic, not thread-safe (callers lock); time is injected for unit tests.
/// </summary>
public sealed class FrameAssembler
{
    public const ushort Magic = 0x4C42;
    public const int HeaderSize = 12;
    public const int MaxChunkBytes = 1200;
    public const int FrameTimeoutMs = 500;
    public const int FecGroup = 8;

    /// <summary>Hard cap on a reassembled frame (well above a 1280×720 JPEG) to bound memory.</summary>
    public const int MaxFrameBytes = 4 * 1024 * 1024;

    private byte[]?[]? _chunks;
    private byte[]?[]? _parity;
    private int _lastChunkLen = -1;
    private uint _frameId;
    private int _received;
    private long _startedMs;
    private long _lastChunkMs;
    private uint? _lastCompletedId;

    /// <summary>v1.19: absolute cap for one frame (the per-chunk timeout alone could keep a trickling frame forever).</summary>
    public const int FrameMaxAgeMs = 3000;

    private const int DroppedMemory = 4;
    private readonly uint[] _droppedIds = new uint[DroppedMemory];
    private int _droppedCount;
    private int _droppedHead;

    /// <summary>True while a frame is partially assembled.</summary>
    public bool IsAssembling => _chunks != null;

    /// <summary>Frames dropped (incomplete) since the last <see cref="Reset"/> — diagnostics only.</summary>
    public int DroppedFrames { get; private set; }

    /// <summary>Chunks rebuilt from XOR parity since the last <see cref="Reset"/> — diagnostics only.</summary>
    public int RecoveredChunks { get; private set; }

    /// <summary>BROADCAST_START (or re-start): forget everything.</summary>
    public void Reset()
    {
        Clear();
        _lastCompletedId = null;
        _droppedCount = 0;
        _droppedHead = 0;
        DroppedFrames = 0;
        RecoveredChunks = 0;
    }

    /// <summary>
    /// Feeds one datagram received at <paramref name="nowMs"/> (monotonic ms). Returns the complete JPEG bytes when
    /// this datagram completes a frame, otherwise null.
    /// </summary>
    public byte[]? Accept(ReadOnlySpan<byte> datagram, long nowMs)
    {
        if (datagram.Length <= HeaderSize || BinaryPrimitives.ReadUInt16BigEndian(datagram) != Magic)
        {
            return null; // too short (empty chunk) or wrong magic
        }

        uint frameId = BinaryPrimitives.ReadUInt32BigEndian(datagram[2..]);
        ushort index = BinaryPrimitives.ReadUInt16BigEndian(datagram[6..]);
        ushort count = BinaryPrimitives.ReadUInt16BigEndian(datagram[8..]);
        ushort reserved = BinaryPrimitives.ReadUInt16BigEndian(datagram[10..]);
        ReadOnlySpan<byte> chunk = datagram[HeaderSize..];
        int groups = (count + FecGroup - 1) / FecGroup;
        bool isParity = index >= count;
        if (count == 0 || index >= count + groups || chunk.Length > MaxChunkBytes || (long)count * MaxChunkBytes > MaxFrameBytes)
        {
            return null;
        }
        if (isParity && (reserved == 0 || reserved > MaxChunkBytes))
        {
            return null; // malformed parity
        }

        if (_lastCompletedId == frameId)
        {
            // Late parity / duplicate of a frame already shown: ignored, and checked BEFORE the frame-change rule so
            // it can never drop the next frame that is being assembled.
            return null;
        }

        if (_chunks != null && Expired(nowMs))
        {
            Drop(); // remembers _frameId → the rest of this frame is ignored below instead of restarting it
        }
        if ((_chunks == null || frameId != _frameId) && WasDropped(frameId))
        {
            return null; // late chunk of a frame already given up on: never drops / restarts anything
        }

        if (_chunks != null && (frameId != _frameId || _chunks.Length != count))
        {
            Drop();
        }

        if (_chunks == null)
        {
            _chunks = new byte[count][];
            _parity = new byte[groups][];
            _frameId = frameId;
            _received = 0;
            _lastChunkLen = -1;
            _startedMs = nowMs;
        }
        _lastChunkMs = nowMs;

        int group;
        if (isParity)
        {
            group = index - count;
            if (_parity![group] != null)
            {
                return null;
            }
            _parity[group] = chunk.ToArray();
            _lastChunkLen = reserved;
        }
        else
        {
            if (_chunks[index] != null)
            {
                return null; // duplicate datagram
            }
            _chunks[index] = chunk.ToArray();
            _received++;
            if (index == count - 1)
            {
                _lastChunkLen = chunk.Length;
            }
            group = index / FecGroup;
        }

        TryRecover(group);
        return _received == _chunks.Length ? Complete() : null;
    }

    /// <summary>Exactly one data chunk missing in <paramref name="group"/> and parity present → rebuild it by XOR.</summary>
    private void TryRecover(int group)
    {
        byte[]? parity = _parity![group];
        if (parity == null)
        {
            return;
        }
        int start = group * FecGroup;
        int end = Math.Min(start + FecGroup, _chunks!.Length);
        int missing = -1;
        for (int i = start; i < end; i++)
        {
            if (_chunks[i] == null)
            {
                if (missing >= 0)
                {
                    return; // ≥ 2 missing: XOR parity can't recover
                }
                missing = i;
            }
        }
        if (missing < 0)
        {
            return;
        }

        bool isLast = missing == _chunks.Length - 1;
        int length = isLast ? _lastChunkLen : MaxChunkBytes;
        if (length <= 0 || length > parity.Length)
        {
            return;
        }

        byte[] rebuilt = new byte[length];
        Array.Copy(parity, rebuilt, length);
        for (int i = start; i < end; i++)
        {
            byte[]? part = _chunks[i];
            if (part == null)
            {
                continue;
            }
            int n = Math.Min(length, part.Length);
            for (int k = 0; k < n; k++)
            {
                rebuilt[k] ^= part[k];
            }
        }
        _chunks[missing] = rebuilt;
        _received++;
        RecoveredChunks++;
    }

    private byte[] Complete()
    {
        int total = 0;
        foreach (byte[]? part in _chunks!)
        {
            total += part!.Length;
        }
        byte[] frame = new byte[total];
        int offset = 0;
        foreach (byte[]? part in _chunks)
        {
            part!.CopyTo(frame, offset);
            offset += part.Length;
        }
        _lastCompletedId = _frameId;
        Clear();
        return frame;
    }

    /// <summary>Drops a partial frame that has been waiting longer than 500 ms (call periodically).</summary>
    public void ExpireStale(long nowMs)
    {
        if (_chunks != null && Expired(nowMs))
        {
            Drop();
        }
    }

    private bool Expired(long nowMs) => nowMs - _lastChunkMs > FrameTimeoutMs || nowMs - _startedMs > FrameMaxAgeMs;

    private bool WasDropped(uint frameId)
    {
        for (int i = 0; i < _droppedCount; i++)
        {
            if (_droppedIds[i] == frameId)
            {
                return true;
            }
        }
        return false;
    }

    private void Drop()
    {
        _droppedIds[_droppedHead] = _frameId;
        _droppedHead = (_droppedHead + 1) % DroppedMemory;
        if (_droppedCount < DroppedMemory)
        {
            _droppedCount++;
        }
        Clear();
        DroppedFrames++;
    }

    private void Clear()
    {
        _chunks = null;
        _parity = null;
        _received = 0;
        _lastChunkLen = -1;
    }
}
