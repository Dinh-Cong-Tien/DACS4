import { describe, expect, it } from 'vitest';
import type { AdminUser, UserPresence } from '../api/types';
import { applyPresence, presenceView, seedPresence } from './presenceStore';

const NOW = new Date('2026-12-15T09:00:00').getTime();
const P = (o: Partial<UserPresence>): UserPresence => ({ userId: 2, online: false, desktopSessions: 0, mobileSessions: 0, onlineSince: null, lastSeenAt: null, ...o });

describe('presenceView', () => {
  it('trực tuyến: thời lượng + thiết bị', () => {
    expect(presenceView(P({ online: true, mobileSessions: 1, onlineSince: '2026-12-15T08:48:00' }), null, NOW)).toEqual({
      online: true,
      text: 'Đang trực tuyến · 12 phút',
      devices: 'Điện thoại',
    });
    expect(presenceView(P({ online: true, desktopSessions: 2, mobileSessions: 1, onlineSince: '2026-12-15T07:30:00' }), null, NOW)).toEqual({
      online: true,
      text: 'Đang trực tuyến · 1 giờ 30 phút',
      devices: '2 máy tính + Điện thoại',
    });
    expect(presenceView(P({ online: true, desktopSessions: 1, onlineSince: '2026-12-15T08:59:40' }), null, NOW)?.text).toBe('Đang trực tuyến · vừa vào');
  });
  it('ngoại tuyến: từ lúc thoát, hoặc lần đăng nhập gần nhất', () => {
    expect(presenceView(P({ lastSeenAt: '2026-12-15T08:55:00' }), null, NOW)?.text).toBe('Ngoại tuyến · 5 phút trước');
    expect(presenceView(P({}), '2026-12-15T07:00:00', NOW)?.text).toBe('Ngoại tuyến · đăng nhập 2 giờ trước');
    expect(presenceView(P({}), null, NOW)?.text).toBe('Ngoại tuyến');
  });
  it('Server cũ (không có presence) → null', () => {
    expect(presenceView(undefined, null, NOW)).toBeNull();
    expect(presenceView(null, null, NOW)).toBeNull();
  });
});

describe('store helpers', () => {
  it('sự kiện ghi đè theo userId; ảnh chụp REST thay dữ liệu cũ', () => {
    const a = applyPresence({}, P({ online: true, mobileSessions: 1 }));
    expect(a[2].online).toBe(true);
    const users = [{ id: 2, presence: P({ lastSeenAt: '2026-12-15T08:55:00' }) }, { id: 3 }] as AdminUser[];
    const b = seedPresence(a, users);
    expect(b[2].online).toBe(false);
    expect(b[3]).toBeUndefined();
  });
});
