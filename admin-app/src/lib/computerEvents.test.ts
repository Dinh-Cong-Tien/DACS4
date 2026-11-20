import { describe, expect, it, vi } from 'vitest';
import { describeStates, emitComputerEvent, failSafeNotice, onComputerEvent, type FailSafeEvent } from './computerEvents';

const base: FailSafeEvent = {
  type: 'FAILSAFE',
  computerId: 5,
  roomId: 1,
  computerName: 'LAB01-PC05',
  timestamp: '2026-11-20T09:31:00',
  silenceSeconds: 17.3,
  states: ['LOCKED'],
  count: 1,
  at: '2026-11-20T09:30:15.000+07:00',
  relocked: true,
};

describe('computerEvents', () => {
  it('describeStates', () => {
    expect(describeStates(['EXAM', 'BROADCAST'])).toBe('đang thi và đang xem trình chiếu');
    expect(describeStates(['X'])).toBe('đang bị điều khiển');
  });
  it('failSafeNotice: khóa lại tự động', () => {
    const n = failSafeNotice(base);
    expect(n.title).toBe('LAB01-PC05 đã tự mở khóa');
    expect(n.body).toContain('17 giây khi đang bị khóa');
    expect(n.body).toContain('khóa lại tự động');
  });
  it('failSafeNotice: ca thi, nhiều lần, không khóa lại', () => {
    const n = failSafeNotice({ ...base, states: ['EXAM'], count: 3, relocked: false, silenceSeconds: 9 });
    expect(n.title).toBe('LAB01-PC05 đã tự mở khóa (3 lần)');
    expect(n.body).toContain('15 giây'); // không bao giờ hiện dưới ngưỡng 15 s
    expect(n.body).toContain('vào lại bài thi');
  });
  it('emit/on: hủy đăng ký, listener lỗi không chặn listener khác', () => {
    const a = vi.fn(() => {
      throw new Error('x');
    });
    const b = vi.fn();
    const offA = onComputerEvent(a);
    const offB = onComputerEvent(b);
    emitComputerEvent(base);
    expect(b).toHaveBeenCalledTimes(1);
    offA();
    offB();
    emitComputerEvent(base);
    expect(b).toHaveBeenCalledTimes(1);
  });
});
