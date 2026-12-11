import { describe, expect, it } from 'vitest';
import { useAuth } from './authStore';
import { WAKE_WATCH_MS, applyWakeStatus, startWakeWatch, useWakeTracker, wakeSummary, type WakeWatch } from './wakeTrackerStore';

const w = (): WakeWatch => ({ startedAt: 1000, targets: { 1: 'PC01', 2: 'PC02', 10: 'PC10' }, online: {} });

describe('theo dõi Wake-on-LAN (v1.7)', () => {
  it('máy lên trong thời gian chờ được ghi nhận, OFFLINE / máy lạ / quá hạn thì không', () => {
    const a = applyWakeStatus(w(), 2, 'ONLINE', 5000)!;
    expect(a.online).toEqual({ 2: 5000 });
    expect(applyWakeStatus(a, 1, 'OFFLINE', 6000)).toBe(a);
    expect(applyWakeStatus(a, 99, 'ONLINE', 6000)).toBe(a);
    expect(applyWakeStatus(a, 1, 'LOCKED', 1000 + WAKE_WATCH_MS + 1)).toBe(a);
    expect(applyWakeStatus(a, 2, 'ONLINE', 7000)).toBe(a); // đã ghi nhận
  });
  it('wakeSummary: đang chờ / hết giờ / đủ máy', () => {
    const a = applyWakeStatus(w(), 2, 'ONLINE', 5000)!;
    expect(wakeSummary(a, 61_000)).toMatchObject({ up: 1, total: 3, pending: ['PC01', 'PC10'], elapsedSec: 60, finished: false });
    expect(wakeSummary(a, 1000 + WAKE_WATCH_MS).finished).toBe(true);
    const all = applyWakeStatus(applyWakeStatus(a, 1, 'ONLINE', 6000), 10, 'IN_EXAM', 7000)!;
    expect(wakeSummary(all, 8000)).toMatchObject({ up: 3, pending: [], finished: true });
  });
  it('v1.19: đăng xuất xóa bảng theo dõi bật máy của phiên trước', () => {
    useAuth.getState().setSession('t', { id: 1, username: 'gv', role: 'ROLE_TEACHER' } as never, 3600);
    startWakeWatch({ 1: 'PC01' });
    expect(useWakeTracker.getState().open).toBe(true);
    useAuth.getState().logout('manual');
    expect(useWakeTracker.getState()).toMatchObject({ watch: null, open: false });
  });
});
