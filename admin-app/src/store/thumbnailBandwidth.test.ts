import { describe, expect, it } from 'vitest';
import { snapshotFileName } from '../components/ScreenThumb';
import { bandwidthKbps, base64Bytes } from './thumbnailStore';

describe('lưới màn hình v1.7', () => {
  it('base64Bytes bỏ phần đệm', () => {
    expect(base64Bytes('QUJD')).toBe(3);
    expect(base64Bytes('QUI=')).toBe(2);
    expect(base64Bytes('QQ==')).toBe(1);
    expect(base64Bytes('')).toBe(0);
  });
  it('bandwidthKbps: chỉ tính mẫu trong cửa sổ 10 s', () => {
    const now = 100_000;
    const samples = [
      { at: now - 11_000, bytes: 999_999 }, // ngoài cửa sổ
      { at: now - 5_000, bytes: 51_200 },
      { at: now - 1_000, bytes: 51_200 },
    ];
    expect(bandwidthKbps(samples, now)).toBe(10); // 100 KB / 10 s
    expect(bandwidthKbps([], now)).toBe(0);
  });
  it('snapshotFileName: tên máy + ngày giờ, ký tự cấm thay bằng _', () => {
    const at = new Date(2026, 10, 20, 9, 5, 7).getTime();
    expect(snapshotFileName('LAB01-PC05', at)).toBe('LAB01-PC05_2026-11-20_09-05-07.jpg');
    expect(snapshotFileName('a/b:c', at)).toBe('a_b_c_2026-11-20_09-05-07.jpg');
  });
});
