import { describe, expect, it } from 'vitest';
import { SOURCE_STALL_MS, StallDetector, letterbox } from './frameSource';

describe('letterbox – giữ tỉ lệ màn hình sinh viên trong khung 1280×720', () => {
  it('cùng tỉ lệ 16:9 → phủ kín', () => {
    expect(letterbox(1920, 1080, 1280, 720)).toEqual({ x: 0, y: 0, w: 1280, h: 720 });
  });
  it('màn hình 4:3 → viền đen hai bên (pillarbox), căn giữa', () => {
    expect(letterbox(1024, 768, 1280, 720)).toEqual({ x: 160, y: 0, w: 960, h: 720 });
  });
  it('màn hình 16:10 → viền đen hai bên', () => {
    expect(letterbox(1920, 1200, 1280, 720)).toEqual({ x: 64, y: 0, w: 1152, h: 720 });
  });
  it('màn hình siêu rộng 21:9 → viền đen trên dưới', () => {
    expect(letterbox(2560, 1080, 1280, 720)).toEqual({ x: 0, y: 90, w: 1280, h: 540 });
  });
  it('1366×768 (laptop) gần 16:9 → nằm trong khung, lệch ≤ 2 px', () => {
    const r = letterbox(1366, 768, 1280, 720);
    expect(r.x + r.w).toBeLessThanOrEqual(1280);
    expect(r.y + r.h).toBeLessThanOrEqual(720);
    expect(Math.abs(r.w - 1280) + Math.abs(r.h - 720)).toBeLessThanOrEqual(2);
  });
  it('kích thước 0 / sai → không ném lỗi, trả cả khung', () => {
    expect(letterbox(0, 0, 1280, 720)).toEqual({ x: 0, y: 0, w: 1280, h: 720 });
  });
});

describe('StallDetector – "Đang chờ hình từ PC05…" khi không có frame > 3 s', () => {
  it('chưa từng có frame: chỉ báo sau 3 s kể từ lúc bắt đầu', () => {
    const d = new StallDetector(1000);
    expect(d.hasFrame).toBe(false);
    expect(d.stalled(1000 + SOURCE_STALL_MS)).toBe(false);
    expect(d.stalled(1000 + SOURCE_STALL_MS + 1)).toBe(true);
  });
  it('frame đều → không stall; ngừng > 3 s → stall; frame mới → hết stall', () => {
    const d = new StallDetector(0);
    d.frame(100);
    expect(d.stalled(2000)).toBe(false);
    expect(d.stalled(3101)).toBe(true);
    d.frame(3200);
    expect(d.stalled(3300)).toBe(false);
    expect(d.hasFrame).toBe(true);
  });
  it('reset → quay về trạng thái chưa có frame', () => {
    const d = new StallDetector(0, 500);
    d.frame(10);
    d.reset(1000);
    expect(d.hasFrame).toBe(false);
    expect(d.stalled(1400)).toBe(false);
    expect(d.stalled(1501)).toBe(true);
  });
});
