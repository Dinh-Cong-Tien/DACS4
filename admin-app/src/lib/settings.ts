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
}

export type ThemePref = 'dark' | 'light' | 'system';

const KEY = 'labmaster.settings';
const DEFAULTS: AppSettings = {
  serverUrl: 'http://localhost:8080',
  nicAddress: '',
  lastRoomId: null,
  showThumbnails: true,
  theme: 'dark',
  sidebarCollapsed: false,
  monitorView: 'grid',
  seatOverlay: 'status',
};

export function loadSettings(): AppSettings {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return { ...DEFAULTS };
    // Bản cũ có cờ `demoMode` (chế độ trình diễn đã bỏ ở v1.3) → bỏ qua khóa lạ.
    const { demoMode: _legacy, ...rest } = JSON.parse(raw) as Partial<AppSettings> & { demoMode?: unknown };
    return { ...DEFAULTS, ...rest };
  } catch {
    return { ...DEFAULTS };
  }
}

export function saveSettings(patch: Partial<AppSettings>): AppSettings {
  const next = { ...loadSettings(), ...patch };
  try {
    localStorage.setItem(KEY, JSON.stringify(next));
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
