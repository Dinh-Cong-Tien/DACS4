import { describe, expect, it } from 'vitest';
import { CHUNK_MAGIC, FEC_GROUP, splitFrame, wireBytes } from './chunker';

const bytes = (n: number) => new Uint8Array(n).map((_, i) => (i * 7 + 3) & 0xff);
const dataChunks = (cs: Buffer[]) => cs.filter((c) => c.readUInt16BE(6) < c.readUInt16BE(8));
const parityChunks = (cs: Buffer[]) => cs.filter((c) => c.readUInt16BE(6) >= c.readUInt16BE(8));

describe('splitFrame', () => {
  it.each([
    [1, 1],
    [1200, 1],
    [1201, 2],
    [102_400, 86],
  ])('%i byte → %i chunk dữ liệu (+ parity)', (size, expected) => {
    expect(splitFrame(1, bytes(size), false)).toHaveLength(expected);
    const withFec = splitFrame(1, bytes(size));
    expect(dataChunks(withFec)).toHaveLength(expected);
    expect(parityChunks(withFec)).toHaveLength(Math.ceil(expected / FEC_GROUP));
  });

  it('ghi header đúng cho từng chunk dữ liệu', () => {
    const chunks = dataChunks(splitFrame(0xdeadbeef, bytes(2500)));
    chunks.forEach((c, i) => {
      expect(c.readUInt16BE(0)).toBe(CHUNK_MAGIC);
      expect(c.readUInt32BE(2)).toBe(0xdeadbeef);
      expect(c.readUInt16BE(6)).toBe(i);
      expect(c.readUInt16BE(8)).toBe(3);
      expect(c.readUInt16BE(10)).toBe(0);
      expect(c.length).toBeLessThanOrEqual(1212);
    });
    expect(chunks[2].length).toBe(12 + 100);
  });

  it('ghép các chunk dữ liệu lại đúng dữ liệu gốc', () => {
    const src = bytes(5000);
    const joined = Buffer.concat(dataChunks(splitFrame(7, src)).map((c) => c.subarray(12)));
    expect(Buffer.compare(joined, Buffer.from(src))).toBe(0);
  });

  it('parity: ChunkIndex = count + g, Reserved = độ dài mảnh cuối, datagram ≤ 1212 B', () => {
    const cs = splitFrame(9, bytes(20_000)); // 17 mảnh → 3 nhóm
    const ps = parityChunks(cs);
    expect(ps.map((p) => p.readUInt16BE(6))).toEqual([17, 18, 19]);
    ps.forEach((p) => expect(p.readUInt16BE(10)).toBe(20_000 - 16 * 1200));
    cs.forEach((c) => expect(c.length).toBeLessThanOrEqual(1212));
    // parity nằm ngay sau nhóm của nó
    expect(cs[8].readUInt16BE(6)).toBe(17);
  });

  it('khôi phục được 1 mảnh mất bất kỳ (kể cả mảnh cuối ngắn) bằng XOR', () => {
    const src = bytes(20_000);
    const cs = splitFrame(3, src);
    const data = dataChunks(cs).map((c) => c.subarray(12));
    const parity = parityChunks(cs).map((c) => c.subarray(12));
    const lastLen = parityChunks(cs)[0].readUInt16BE(10);
    for (let lost = 0; lost < data.length; lost++) {
      const g = Math.floor(lost / FEC_GROUP);
      const rec = Buffer.from(parity[g]);
      for (let i = g * FEC_GROUP; i < Math.min((g + 1) * FEC_GROUP, data.length); i++) {
        if (i === lost) continue;
        for (let k = 0; k < data[i].length; k++) rec[k] ^= data[i][k];
      }
      const len = lost === data.length - 1 ? lastLen : 1200;
      expect(Buffer.compare(rec.subarray(0, len), data[lost])).toBe(0);
    }
  });

  it('wireBytes tính đúng tổng byte trên dây', () => {
    const cs = splitFrame(1, bytes(20_000));
    const real = cs.reduce((a, c) => a + c.length, 0);
    expect(wireBytes(20_000)).toBeGreaterThanOrEqual(real); // ước lượng trên (parity coi như đủ 1200 B)
    expect(wireBytes(20_000) - real).toBeLessThan(1200 * 3);
  });

  it('frame rỗng → ném lỗi', () => {
    expect(() => splitFrame(1, new Uint8Array(0))).toThrow();
  });
});
