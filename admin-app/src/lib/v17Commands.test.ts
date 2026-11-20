import { describe, expect, it } from 'vitest';
import type { Computer, StatusEvent } from '../api/types';
import { applyStatus } from '../store/computerStore';
import { fmtAuditDetails } from './auditDetails';
import { fmtClock, fmtDelay } from './commandSummary';

const pc = (over: Partial<Computer> = {}): Computer => ({
  id: 1,
  computerName: 'PC01',
  ipAddress: '1.1.1.1',
  macAddress: '',
  status: 'ONLINE',
  specs: null,
  lastHeartbeat: null,
  latestMetrics: null,
  ...over,
});
const ev = (status: StatusEvent['status'], autoUnlockAt?: string | null): StatusEvent => ({
  computerId: 1,
  roomId: 1,
  computerName: 'PC01',
  status,
  ipAddress: '1.1.1.1',
  timestamp: '2026-11-20T09:00:00',
  autoUnlockAt,
});

describe('v1.7 lệnh: khóa có thời hạn, đếm ngược', () => {
  it('fmtClock / fmtDelay', () => {
    expect(fmtClock('2026-11-20T09:35:07')).toBe('09:35');
    expect(fmtClock('2026-11-20T09:35:07', true)).toBe('09:35:07');
    expect(fmtClock(null)).toBe('—');
    expect(fmtClock('hỏng')).toBe('—');
    expect(fmtDelay(30)).toBe('30 giây');
    expect(fmtDelay(120)).toBe('2 phút');
    expect(fmtDelay(90)).toBe('1 phút 30 giây');
  });
  it('applyStatus: LOCKED mang hạn, mở khóa xóa hạn, mất kết nối giữ hạn', () => {
    const cs: Record<number, Computer> = { 1: pc() };
    applyStatus(cs, [1], ev('LOCKED', '2026-11-20T09:35:00'), 1);
    expect(cs[1].autoUnlockAt).toBe('2026-11-20T09:35:00');
    applyStatus(cs, [1], ev('OFFLINE'), 1);
    expect(cs[1].autoUnlockAt).toBe('2026-11-20T09:35:00');
    applyStatus(cs, [1], ev('LOCKED'), 1); // khóa lại không hạn
    expect(cs[1].autoUnlockAt).toBeNull();
    applyStatus(cs, [1], ev('LOCKED', '2026-11-20T10:00:00'), 1);
    applyStatus(cs, [1], ev('ONLINE'), 1);
    expect(cs[1].autoUnlockAt).toBeNull();
  });
  it('nhật ký: tự mở khóa, đếm ngược, mức tin nhắn', () => {
    expect(fmtAuditDetails('LOCK_SCREEN', 'Tập trung, autoUnlock=15m')).toBe('Tập trung · tự mở khóa sau 15 phút');
    expect(fmtAuditDetails('UNLOCK_SCREEN', 'AUTO, sau 15 phút')).toBe('tự động · sau 15 phút');
    expect(fmtAuditDetails('SHUTDOWN', 'Lưu bài, delay=60s')).toBe('Lưu bài · đếm ngược 60 giây');
    expect(fmtAuditDetails('SEND_MESSAGE', 'Dừng làm bài, level=URGENT')).toBe('Dừng làm bài · mức khẩn');
    expect(fmtAuditDetails('CANCEL_POWER', 'action=SHUTDOWN')).toBe('Tắt máy');
  });
});
