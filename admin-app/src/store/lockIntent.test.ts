import { describe, expect, it } from 'vitest';
import type { Computer, StatusEvent } from '../api/types';
import { isLockOn } from '../components/ComputerCard';
import { applyStatus } from './computerStore';

// v1.8.4: khóa máy đang tắt → thẻ hiện "Sẽ khóa khi bật" và nút Mở khóa (hủy hẹn); máy bật lên → Đang khóa.
const base = { id: 7, roomId: 1, computerName: 'PC07', ipAddress: '10.0.0.7', macAddress: 'x', status: 'OFFLINE' } as unknown as Computer;
const ev = (status: StatusEvent['status'], extra: Partial<StatusEvent> = {}): StatusEvent =>
  ({ computerId: 7, roomId: 1, computerName: 'PC07', status, ipAddress: '10.0.0.7', timestamp: '2026-11-27T09:00:00', ...extra });

function run(events: StatusEvent[], start: Computer = base) {
  const computers: Record<number, Computer> = { 7: { ...start } };
  let order = [7];
  for (const e of events) order = applyStatus(computers, order, e, 1);
  return computers[7];
}

describe('ý định khóa (lockRequested)', () => {
  it('khóa máy đang tắt → lockRequested, nút thành Mở khóa', () => {
    const c = run([ev('OFFLINE', { lockRequested: true })]);
    expect(c.lockRequested).toBe(true);
    expect(isLockOn(c)).toBe(true);
  });
  it('mở khóa máy đang tắt (hủy hẹn) → nút về Khóa', () => {
    const c = run([ev('OFFLINE', { lockRequested: true }), ev('OFFLINE', { lockRequested: false })]);
    expect(isLockOn(c)).toBe(false);
  });
  it('máy bật lên bị khóa → LOCKED; mở khóa → ONLINE xóa cờ', () => {
    const locked = run([ev('OFFLINE', { lockRequested: true }), ev('LOCKED')]);
    expect(locked.status).toBe('LOCKED');
    expect(isLockOn(locked)).toBe(true);
    const open = run([ev('LOCKED'), ev('ONLINE')]);
    expect(open.lockRequested).toBe(false);
    expect(isLockOn(open)).toBe(false);
  });
  it('máy đang khóa mất mạng → vẫn giữ ý định khóa (sẽ khóa lại khi kết nối)', () => {
    const c = run([ev('LOCKED'), ev('OFFLINE')]);
    expect(isLockOn(c)).toBe(true);
  });
  it('máy online bình thường → Khóa', () => {
    expect(isLockOn({ ...base, status: 'ONLINE' } as Computer)).toBe(false);
    expect(isLockOn({ ...base, status: 'OFFLINE', lockRequested: null } as Computer)).toBe(false);
  });
});
