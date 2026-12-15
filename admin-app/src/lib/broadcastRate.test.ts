import { describe, expect, it } from 'vitest';
import { HD_MIN_BUDGET, RATE_MIN, admitFrame, frameSizeFor, initialRate, nextRate } from './broadcastRate';

const MAX = 1024 * 1024;
const s = (fps: number, lossPercent: number, at = 10_000) => ({ fps, lossPercent, at });

describe('nextRate – trình chiếu tự điều tiết theo máy nhận', () => {
  it('máy nhận mất gói nhiều → giảm 40 %, rồi chờ 4 s mới giảm tiếp', () => {
    const r1 = nextRate(initialRate(MAX), MAX, [s(10, 12)], 15, 10_000);
    expect(r1.budget).toBe(Math.round(MAX * 0.6));
    const r2 = nextRate(r1, MAX, [s(10, 12)], 15, 11_000);
    expect(r2.budget).toBe(r1.budget); // đang chờ số liệu mới
    const r3 = nextRate(r2, MAX, [s(10, 12, 15_000)], 15, 15_000);
    expect(r3.budget).toBe(Math.round(r1.budget * 0.6));
  });
  it('nhận chưa tới 60 % số khung đã gửi (đường không chở kịp, xếp hàng) → giảm', () => {
    expect(nextRate(initialRate(MAX), MAX, [s(6, 0)], 18, 10_000).budget).toBeLessThan(MAX);
  });
  it('mọi máy nhận tốt → tăng 15 % tới trần', () => {
    const low = { budget: 400 * 1024, holdUntil: 0 };
    expect(nextRate(low, MAX, [s(17, 0.2)], 18, 10_000).budget).toBe(Math.round(400 * 1024 * 1.25));
    expect(nextRate({ budget: MAX, holdUntil: 0 }, MAX, [s(18, 0)], 18, 10_000).budget).toBe(MAX);
  });
  it('màn hình đứng yên (gửi < 3 khung/giây) → không phạt vì fps thấp', () => {
    expect(nextRate(initialRate(MAX), MAX, [s(1, 0)], 1, 10_000).budget).toBe(MAX);
  });
  it('không có số liệu mới → giữ nguyên; không xuống dưới mức tối thiểu', () => {
    expect(nextRate(initialRate(MAX), MAX, [s(1, 50, 1_000)], 15, 10_000).budget).toBe(MAX);
    let st = initialRate(MAX);
    for (let t = 0; t < 20; t++) st = nextRate(st, MAX, [s(1, 50, t * 5000)], 15, t * 5000);
    expect(st.budget).toBe(RATE_MIN);
  });
  it('trần giảm (vd. có máy khác mạng) → ngân sách bị kẹp theo', () => {
    expect(nextRate({ budget: 2 * MAX, holdUntil: 0 }, MAX, [], 10, 10_000).budget).toBe(MAX);
  });
});

describe('frameSizeFor', () => {
  it('ngân sách thấp → 720p, đủ rộng → 1080p', () => {
    expect(frameSizeFor(HD_MIN_BUDGET - 1)).toEqual({ w: 1280, h: 720 });
    expect(frameSizeFor(HD_MIN_BUDGET)).toEqual({ w: 1920, h: 1080 });
  });
});

describe('admitFrame (v1.19 – cổng ngân sách không kẹt)', () => {
  it('trong ngân sách → cho đi; vượt → bỏ', () => {
    expect(admitFrame(100_000, 0, 50_000, 200_000)).toBe(true);
    expect(admitFrame(100_000, 60_000, 50_000, 200_000)).toBe(false);
  });
  it('khung lớn hơn cả ngân sách/giây vẫn đi khi cửa sổ trống → trình chiếu không đứng vĩnh viễn', () => {
    expect(admitFrame(0, 0, 226 * 1024, 150 * 1024)).toBe(true);
    expect(admitFrame(1, 0, 226 * 1024, 150 * 1024)).toBe(false);
    expect(admitFrame(0, 10, 226 * 1024, 150 * 1024)).toBe(false); // đang nén 1 khung → chờ
  });
});
