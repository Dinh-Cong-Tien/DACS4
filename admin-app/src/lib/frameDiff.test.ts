import { describe, expect, it } from 'vitest';
import { FrameChangeDetector, toLuma, wireBytes } from './frameDiff';

const frame = (fill: number, n = 160 * 90) => new Uint8Array(n).fill(fill);

describe('toLuma', () => {
  it('trắng → 255, đen → 0, xanh lá sáng hơn xanh dương', () => {
    const y = toLuma(new Uint8Array([255, 255, 255, 255, 0, 0, 0, 255, 0, 255, 0, 255, 0, 0, 255, 255]));
    expect(y[0]).toBeGreaterThanOrEqual(254);
    expect(y[1]).toBe(0);
    expect(y[2]).toBeGreaterThan(y[3]);
  });
});

describe('FrameChangeDetector', () => {
  it('frame đầu tiên luôn gửi', () => {
    expect(new FrameChangeDetector().shouldSend(frame(10), 0)).toBe(true);
  });

  it('frame giống hệt → bỏ; sau 1s → keyframe', () => {
    const d = new FrameChangeDetector();
    d.markSent(frame(10), 0);
    expect(d.shouldSend(frame(10), 100)).toBe(false);
    expect(d.shouldSend(frame(10), 999)).toBe(false);
    expect(d.shouldSend(frame(10), 1000)).toBe(true);
    expect(d.skipped).toBe(2);
  });

  it('nhiễu nhỏ ≤ ngưỡng → bỏ; con trỏ chuột (vài điểm đổi mạnh) → gửi', () => {
    const d = new FrameChangeDetector();
    d.markSent(frame(100), 0);
    expect(d.shouldSend(frame(105), 100)).toBe(false); // lệch 5 ≤ 6
    const cursor = frame(100);
    cursor[500] = 255;
    cursor[501] = 255;
    cursor[660] = 0;
    expect(d.shouldSend(cursor, 100)).toBe(true);
  });

  it('1 điểm lẻ đổi (dưới minChangedPixels) → bỏ', () => {
    const d = new FrameChangeDetector();
    d.markSent(frame(100), 0);
    const one = frame(100);
    one[7] = 0;
    expect(d.shouldSend(one, 50)).toBe(false);
  });
});

describe('wireBytes', () => {
  it('40 KB JPEG → cộng header + parity (~+14%)', () => {
    const w = wireBytes(40 * 1024);
    expect(w).toBeGreaterThan(40 * 1024);
    expect(w / (40 * 1024)).toBeLessThan(1.16);
  });
});
