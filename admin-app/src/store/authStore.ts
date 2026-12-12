import { create } from 'zustand';
import type { User } from '../api/types';

export interface RoomAccess {
  roomIds: number[];
  /** ADMIN: luôn thấy mọi phòng. */
  allRooms: boolean;
}

export type LogoutReason = 'manual' | 'expired' | 'unauthorized' | null;

interface AuthState {
  token: string | null;
  user: User | null;
  /** epoch ms */
  expiresAt: number | null;
  logoutReason: LogoutReason;
  /** v1.5: phòng được phân công từ GET /auth/me (null = chưa tải). */
  access: RoomAccess | null;
  setAccess: (access: RoomAccess | null) => void;
  /** FT-01: tài khoản phải đổi mật khẩu trước khi dùng app. */
  mustChangePassword: boolean;
  setMustChangePassword: (v: boolean) => void;
  setSession: (token: string, user: User, expiresInSeconds: number, mustChangePassword?: boolean) => void;
  logout: (reason: Exclude<LogoutReason, null>) => void;
}

let expiryTimer: ReturnType<typeof setTimeout> | null = null;

function jwtExp(token: string): number | null {
  try {
    const payload = JSON.parse(atob(token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/')));
    return typeof payload.exp === 'number' ? payload.exp * 1000 : null;
  } catch {
    return null;
  }
}

// Token chỉ giữ trong bộ nhớ: mở lại app phải đăng nhập lại (docs/06 Mục 5).
export const useAuth = create<AuthState>((set, get) => ({
  token: null,
  user: null,
  expiresAt: null,
  logoutReason: null,
  access: null,
  setAccess: (access) => set({ access }),
  mustChangePassword: false,
  setMustChangePassword: (mustChangePassword) => set({ mustChangePassword }),
  setSession: (token, user, expiresInSeconds, mustChangePassword = false) => {
    const expiresAt = jwtExp(token) ?? Date.now() + expiresInSeconds * 1000;
    if (expiryTimer) clearTimeout(expiryTimer);
    // setTimeout giới hạn ~24.8 ngày; token 24h nằm trong giới hạn.
    expiryTimer = setTimeout(() => get().logout('expired'), Math.max(0, expiresAt - Date.now()));
    set({ token, user, expiresAt, logoutReason: null, access: null, mustChangePassword });
  },
  logout: (reason) => {
    if (expiryTimer) clearTimeout(expiryTimer);
    expiryTimer = null;
    if (!get().token) return;
    // Chạy TRƯỚC khi xóa token để các request dọn dẹp (vd. broadcast/stop) còn JWT hợp lệ.
    for (const cb of beforeLogout) {
      try {
        cb();
      } catch {
        /* bỏ qua */
      }
    }
    set({ token: null, user: null, expiresAt: null, logoutReason: reason, access: null, mustChangePassword: false });
  },
}));

export const isAdmin = (u: User | null) => u?.role === 'ROLE_ADMIN';

const beforeLogout = new Set<() => void>();
/** Đăng ký việc cần làm ngay trước khi đăng xuất (token vẫn còn). */
export function onBeforeLogout(cb: () => void): () => void {
  beforeLogout.add(cb);
  return () => beforeLogout.delete(cb);
}
