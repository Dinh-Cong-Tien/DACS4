// Phiên đăng nhập: địa chỉ Server, JWT, người dùng (+ phòng được phân công). Lưu bằng SecureStore để mở lại app không phải đăng nhập.
import { create } from 'zustand';
import { api } from '../api/endpoints';
import { ApiError, configureHttp } from '../api/http';
import { realtime } from '../api/realtime';
import type { MeResponse } from '../api/types';
import { normalizeServerUrl } from '../lib/serverUrl';
import { getItem, KEYS, removeItem, setItem } from '../lib/storage';

export type Phase = 'loading' | 'out' | 'in';

interface AuthState {
  phase: Phase;
  serverUrl: string;
  lastUsername: string;
  user: MeResponse | null;
  /** Lý do lần đăng xuất gần nhất (hiện ở màn đăng nhập). */
  notice: string | null;
  restore: () => Promise<void>;
  login: (server: string, username: string, password: string) => Promise<void>;
  logout: (reason?: 'manual' | 'expired') => Promise<void>;
  refreshMe: () => Promise<void>;
}

const isAdmin = (u: MeResponse | null) => u?.role === 'ROLE_ADMIN';
export const useIsAdmin = () => useAuth((s) => isAdmin(s.user));

function startSession(serverUrl: string, token: string) {
  configureHttp({ baseUrl: serverUrl, token, onUnauthorized: () => void useAuth.getState().logout('expired') });
  realtime.start(serverUrl, token, () => void useAuth.getState().logout('expired'));
}

export const useAuth = create<AuthState>((set, get) => ({
  phase: 'loading',
  serverUrl: '',
  lastUsername: '',
  user: null,
  notice: null,

  restore: async () => {
    const [serverUrl, token, exp, userJson, lastUsername] = await Promise.all([
      getItem(KEYS.server),
      getItem(KEYS.token),
      getItem(KEYS.tokenExp),
      getItem(KEYS.user),
      getItem(KEYS.lastUsername),
    ]);
    set({ serverUrl: serverUrl ?? '', lastUsername: lastUsername ?? '' });
    if (serverUrl) configureHttp({ baseUrl: serverUrl });
    const expired = !exp || Number(exp) <= Date.now() + 60_000;
    if (!serverUrl || !token || expired) {
      if (token) await removeItem(KEYS.token);
      set({ phase: 'out', notice: token && expired ? 'Phiên đăng nhập đã hết hạn, vui lòng đăng nhập lại.' : null });
      return;
    }
    let cached: MeResponse | null = null;
    try {
      cached = userJson ? (JSON.parse(userJson) as MeResponse) : null;
    } catch {
      cached = null;
    }
    startSession(serverUrl, token);
    try {
      const me = await api.me();
      await setItem(KEYS.user, JSON.stringify(me));
      set({ user: me, phase: 'in', notice: null });
    } catch (e) {
      if (e instanceof ApiError && e.status === 401) return; // logout() đã chạy qua onUnauthorized
      // Mất mạng lúc mở app: vẫn vào bằng thông tin đã lưu, realtime tự kết nối lại
      if (cached) set({ user: cached, phase: 'in' });
      else {
        realtime.stop();
        set({ phase: 'out', notice: e instanceof Error ? e.message : null });
      }
    }
  },

  login: async (server, username, password) => {
    const serverUrl = normalizeServerUrl(server);
    configureHttp({ baseUrl: serverUrl, token: null });
    const res = await api.login(username.trim(), password);
    const token = res.accessToken;
    configureHttp({ token });
    const me = await api.me().catch(() => res.user as MeResponse);
    await Promise.all([
      setItem(KEYS.server, serverUrl),
      setItem(KEYS.token, token),
      setItem(KEYS.tokenExp, String(Date.now() + res.expiresInSeconds * 1000)),
      setItem(KEYS.user, JSON.stringify(me)),
      setItem(KEYS.lastUsername, username.trim()),
    ]);
    startSession(serverUrl, token);
    set({ serverUrl, user: me, lastUsername: username.trim(), phase: 'in', notice: null });
  },

  logout: async (reason = 'manual') => {
    if (get().phase === 'out') return;
    realtime.stop();
    configureHttp({ token: null });
    await Promise.all([removeItem(KEYS.token), removeItem(KEYS.tokenExp), removeItem(KEYS.user)]);
    set({
      phase: 'out',
      user: null,
      notice: reason === 'expired' ? 'Phiên đăng nhập đã hết hạn hoặc bị từ chối, vui lòng đăng nhập lại.' : null,
    });
  },

  refreshMe: async () => {
    try {
      const me = await api.me();
      await setItem(KEYS.user, JSON.stringify(me));
      set({ user: me });
    } catch {
      /* giữ thông tin cũ */
    }
  },
}));
