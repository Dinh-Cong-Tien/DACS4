// Chia 1 frame JPEG thành các datagram UDP theo docs/01 Mục 7.
// Header 12 byte, Big-Endian:
// [Magic 0x4C42: 2B][FrameId: 4B][ChunkIndex: 2B][ChunkCount: 2B][Reserved: 2B][payload ≤ 1200B]

export const CHUNK_MAGIC = 0x4c42;
export const CHUNK_HEADER_BYTES = 12;
export const MAX_CHUNK_PAYLOAD = 1200;
export const FEC_GROUP = 8;

function header(buf: Buffer, frameId: number, index: number, count: number, reserved: number) {
  buf.writeUInt16BE(CHUNK_MAGIC, 0);
  buf.writeUInt32BE(frameId, 2);
  buf.writeUInt16BE(index, 6);
  buf.writeUInt16BE(count, 8);
  buf.writeUInt16BE(reserved, 10);
}

/**
 * @param fec true → chèn mảnh parity ngay sau mỗi nhóm (để bên nhận khôi phục sớm, không chờ hết frame).
 */
export function splitFrame(frameId: number, jpeg: Uint8Array, fec = true): Buffer[] {
  if (jpeg.byteLength === 0) {
    throw new Error('Không gửi frame rỗng (docs/01 Mục 7)');
  }
  const chunkCount = Math.ceil(jpeg.byteLength / MAX_CHUNK_PAYLOAD);
  const groups = fec ? Math.ceil(chunkCount / FEC_GROUP) : 0;
  if (chunkCount + groups > 0xffff) {
    throw new Error(`Frame quá lớn: ${jpeg.byteLength} byte`);
  }
  const id = frameId >>> 0;
  const lastLen = jpeg.byteLength - (chunkCount - 1) * MAX_CHUNK_PAYLOAD;
  const out: Buffer[] = [];
  let parity: Buffer | null = null;
  let parityLen = 0;

  for (let i = 0; i < chunkCount; i++) {
    const start = i * MAX_CHUNK_PAYLOAD;
    const end = Math.min(start + MAX_CHUNK_PAYLOAD, jpeg.byteLength);
    const data = jpeg.subarray(start, end);
    const datagram = Buffer.allocUnsafe(CHUNK_HEADER_BYTES + data.byteLength);
    header(datagram, id, i, chunkCount, 0);
    datagram.set(data, CHUNK_HEADER_BYTES);
    out.push(datagram);

    if (fec) {
      if (!parity) {
        parity = Buffer.alloc(MAX_CHUNK_PAYLOAD); // đệm 0
        parityLen = 0;
      }
      for (let k = 0; k < data.byteLength; k++) parity[k] ^= data[k];
      parityLen = Math.max(parityLen, data.byteLength);
      const groupEnds = (i + 1) % FEC_GROUP === 0 || i === chunkCount - 1;
      if (groupEnds) {
        const g = Math.floor(i / FEC_GROUP);
        const p = Buffer.allocUnsafe(CHUNK_HEADER_BYTES + parityLen);
        header(p, id, chunkCount + g, chunkCount, lastLen);
        parity.copy(p, CHUNK_HEADER_BYTES, 0, parityLen);
        out.push(p);
        parity = null;
      }
    }
  }
  return out;
}

/** Tổng byte trên dây của 1 frame (gồm header + parity) – dùng để tính ngân sách băng thông. */
export function wireBytes(jpegBytes: number, fec = true): number {
  const n = Math.ceil(jpegBytes / MAX_CHUNK_PAYLOAD);
  const groups = fec ? Math.ceil(n / FEC_GROUP) : 0;
  return jpegBytes + n * CHUNK_HEADER_BYTES + groups * (CHUNK_HEADER_BYTES + MAX_CHUNK_PAYLOAD);
}
