// Cấu hình lưu trong localStorage (docs/06 Mục 0).

export interface AppSettings {
  serverUrl: string;
  nicAddress: string;
  lastRoomId: number | null;
  /** Dashboard: hiện ảnh màn hình thu nhỏ trên thẻ máy (v1.2). */
  showThumbnails: boolean;
  /** Giao diện: tối (mặc định) / sáng / theo hệ thống – xem lib/theme.ts và public/theme-init.js. */
  theme: ThemePref;
  /** Thanh bên thu gọn chỉ còn biểu tượng. */
  sidebarCollapsed: boolean;
  /** v1.6 F2: trang Giám sát hiển thị "Lưới" thẻ máy hay "Sơ đồ phòng". */
  monitorView: 'grid' | 'map';
  /** v1.6 F2: lớp phủ của sơ đồ phòng. */
  seatOverlay: 'status' | 'cpu' | 'alerts';
  /** UX-07: cỡ chữ toàn app (đổi cỡ chữ gốc của <html>; mọi cỡ chữ theo rem co giãn theo). */
  fontScale: FontScale;
  /** FT-07: thông báo Windows khi app đang thu nhỏ (vi phạm, giơ tay, cảnh báo tài nguyên). */
  desktopNotify: boolean;
  /** FT-09: bộ lọc trạng thái gần nhất của trang Giám sát. */
  monitorFilter: string;
  /** FT-09: trang đang mở lần trước theo vai trò (mở lại app → về đúng trang đó). */
  lastPage: { admin?: string; teacher?: string };
  /** FT-10: tương phản cao (viền, chữ phụ đậm hơn; vòng focus dày hơn). */
  highContrast: boolean;
}

export type FontScale = 'sm' | 'md' | 'lg';
/** Cỡ chữ gốc (px) theo lựa chọn – giữ khớp public/theme-init.js. */
export const FONT_SCALE_PX: Record<FontScale, number> = { sm: 15, md: 16, lg: 17.5 };

export type ThemePref = 'dark' | 'light' | 'system';

const KEY = 'labmaster.settings';

/**
 * Địa chỉ Server do người triển khai đặt, người dùng không sửa được trong app (sửa nhầm → app hỏng):
 * 1) biến môi trường LABMASTER_SERVER_URL hoặc file `labmaster.env` cạnh file .exe (Electron main đọc, preload chuyển vào),
 * 2) VITE_SERVER_URL lúc build (`admin-app/.env.production`), 3) mặc định http://localhost:8080.
 */
export function configuredServerUrl(): string {
  const candidates = [typeof window !== 'undefined' ? window.labmaster?.serverUrl : undefined, import.meta.env.VITE_SERVER_URL as string | undefined];
  for (const c of candidates) {
    if (!c) continue;
    try {
      return normalizeServerUrl(c);
    } catch {
      /* giá trị sai → thử nguồn kế tiếp */
    }
  }
  return 'http://localhost:8080';
}
const DEFAULTS: AppSettings = {
  serverUrl: 'http://localhost:8080',
  nicAddress: '',
  lastRoomId: null,
  showThumbnails: true,
  theme: 'dark',
  sidebarCollapsed: false,
  monitorView: 'grid',
  seatOverlay: 'status',
  fontScale: 'md',
  desktopNotify: true,
  monitorFilter: 'ALL',
  lastPage: {},
  highContrast: false,
};

export function loadSettings(): AppSettings {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return { ...DEFAULTS, serverUrl: configuredServerUrl() };
    // Bản cũ có cờ `demoMode` (chế độ trình diễn đã bỏ ở v1.3) → bỏ qua khóa lạ.
    const { demoMode: _legacy, ...rest } = JSON.parse(raw) as Partial<AppSettings> & { demoMode?: unknown };
    // serverUrl cũ lưu trong máy (bản ≤ v1.20 cho sửa) bị bỏ qua
    return { ...DEFAULTS, ...rest, serverUrl: configuredServerUrl() };
  } catch {
    return { ...DEFAULTS, serverUrl: configuredServerUrl() };
  }
}

export function saveSettings(patch: Partial<AppSettings>): AppSettings {
  const { serverUrl: _ignored, ...rest } = { ...loadSettings(), ...patch };
  const next = { ...rest, serverUrl: configuredServerUrl() };
  try {
    localStorage.setItem(KEY, JSON.stringify(rest));
  } catch {
    /* bộ nhớ bị chặn: vẫn dùng giá trị trong phiên */
  }
  return next;
}

/** http://host:port → ws://host:port/ws-lab (không hard-code 8080). */
export function toWsUrl(serverUrl: string): string {
  const u = new URL(serverUrl);
  u.protocol = u.protocol === 'https:' ? 'wss:' : 'ws:';
  u.pathname = '/ws-lab';
  u.search = '';
  u.hash = '';
  return u.toString();
}

export function normalizeServerUrl(input: string): string {
  let s = input.trim();
  if (!/^https?:\/\//i.test(s)) s = 'http://' + s;
  const u = new URL(s);
  return `${u.protocol}//${u.host}`;
}

/** UUID ngẫu nhiên mỗi lần mở app (docs/03 Mục 2.6). */
export const clientId: string = crypto.randomUUID();

/** FT-09: trang mở đầu sau khi đăng nhập – trang lần trước nếu còn là trang hợp lệ trong thanh bên, ngược lại Tổng quan. */
export function startPage(admin: boolean, valid: readonly string[]): string {
  const p = loadSettings().lastPage[admin ? 'admin' : 'teacher'];
  return p && valid.includes(p) ? p : '/overview';
}

export function rememberPage(admin: boolean, path: string, valid: readonly string[]) {
  if (!valid.includes(path)) return;
  const cur = loadSettings().lastPage;
  if (cur[admin ? 'admin' : 'teacher'] === path) return;
  saveSettings({ lastPage: { ...cur, [admin ? 'admin' : 'teacher']: path } });
}
