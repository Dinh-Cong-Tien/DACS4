import { useEffect, useRef } from 'react';
import { create } from 'zustand';
import { realtime } from '../api/realtime';
import type { AdminUser, UserPresence } from '../api/types';
import { fmtAgo } from '../lib/format';

/**
 * v1.21: tài khoản nào đang mở app (máy tính / điện thoại) – chỉ quản trị viên thấy.
 * Nguồn: `presence` trong GET /users (ảnh chụp) + `/topic/presence` (thay đổi tức thời).
 */
export const usePresence = create<{ byUser: Record<number, UserPresence> }>(() => ({ byUser: {} }));

export function applyPresence(byUser: Record<number, UserPresence>, e: UserPresence): Record<number, UserPresence> {
  return { ...byUser, [e.userId]: e };
}

/** Ảnh chụp REST mới nhất thay cho dữ liệu cũ trong store. */
export function seedPresence(byUser: Record<number, UserPresence>, users: readonly AdminUser[]): Record<number, UserPresence> {
  const next = { ...byUser };
  for (const u of users) if (u.presence) next[u.id] = u.presence;
  return next;
}

/**
 * Nạp ảnh chụp từ danh sách tài khoản và nghe /topic/presence. Chỉ đăng ký topic khi Server trả trường `presence`
 * (Server cũ chưa có topic → đăng ký sẽ bị từ chối). Kết nối lại → gọi `reload` để bù sự kiện bị lỡ.
 */
export function usePresenceFeed(users: readonly AdminUser[] | null | undefined, reload?: () => void): Record<number, UserPresence> {
  const supported = !!users?.some((u) => u.presence !== undefined);
  useEffect(() => {
    if (users) usePresence.setState((s) => ({ byUser: seedPresence(s.byUser, users) }));
  }, [users]);
  const reloadRef = useRef(reload);
  reloadRef.current = reload;
  useEffect(() => {
    if (!supported) return;
    const off = realtime.subscribe('/topic/presence', (e: UserPresence) => usePresence.setState((s) => ({ byUser: applyPresence(s.byUser, e) })));
    let first = true; // onConnected gọi ngay khi đang kết nối – lần đầu đã có dữ liệu REST
    const offConn = realtime.onConnected(() => {
      if (first) {
        first = false;
        return;
      }
      reloadRef.current?.();
    });
    return () => {
      off();
      offConn();
    };
  }, [supported]);
  return usePresence((s) => s.byUser);
}

export interface PresenceView {
  online: boolean;
  /** "Đang trực tuyến · 12 phút" / "Ngoại tuyến · 5 phút trước" */
  text: string;
  /** "Điện thoại", "Máy tính + Điện thoại", "2 máy tính"… (chỉ khi trực tuyến) */
  devices: string | null;
}

function minutesSince(iso: string, now: number): number {
  return Math.max(0, Math.floor((now - new Date(iso).getTime()) / 60000));
}

function spanText(min: number): string {
  if (min < 1) return 'vừa vào';
  if (min < 60) return `${min} phút`;
  const h = Math.floor(min / 60);
  return min % 60 ? `${h} giờ ${min % 60} phút` : `${h} giờ`;
}

function count(n: number, word: string): string {
  return n === 1 ? word : `${n} ${word.toLowerCase()}`;
}

/** Nhãn hiển thị; `lastLoginAt` dùng khi Server chưa thấy tài khoản kể từ lúc khởi động. */
export function presenceView(p: UserPresence | null | undefined, lastLoginAt: string | null | undefined, now = Date.now()): PresenceView | null {
  if (!p) return null;
  if (p.online) {
    const parts = [p.desktopSessions ? count(p.desktopSessions, 'Máy tính') : '', p.mobileSessions ? count(p.mobileSessions, 'Điện thoại') : ''].filter(Boolean);
    const since = p.onlineSince ? spanText(minutesSince(p.onlineSince, now)) : '';
    return { online: true, text: since ? `Đang trực tuyến · ${since}` : 'Đang trực tuyến', devices: parts.join(' + ') || null };
  }
  if (p.lastSeenAt) return { online: false, text: `Ngoại tuyến · ${fmtAgo(p.lastSeenAt, now)}`, devices: null };
  return { online: false, text: lastLoginAt ? `Ngoại tuyến · đăng nhập ${fmtAgo(lastLoginAt, now)}` : 'Ngoại tuyến', devices: null };
}
