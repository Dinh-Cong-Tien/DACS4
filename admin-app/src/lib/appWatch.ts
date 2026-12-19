// v1.22 – "Quét nhanh" trang Giám sát (hàm thuần, có test): không phải nhìn từng màn hình khi quản lý nhiều máy.
//  1) Ứng dụng cần để ý: so ứng dụng đang dùng (tiến trình + tiêu đề cửa sổ, gửi mỗi 2 s qua METRICS) với danh sách
//     từ khóa của giảng viên → máy khớp lên hàng "Cần chú ý" (không tắt ứng dụng, chỉ báo).
//  2) Gom máy theo ứng dụng đang mở: "VS Code · 20 máy, Chrome · 4 máy, Zalo · 1 máy" – máy khác số đông lộ ra ngay;
//     bấm 1 nhóm → lưới chỉ còn các máy đó.
import { create } from 'zustand';
import type { ActiveApp, Computer } from '../api/types';
import { appsOf, friendlyAppName } from './appNames';
import { fold } from './roomSearch';

/** Từ khóa mặc định: mạng xã hội / chat, AI, điều khiển từ xa, giải trí. Khớp tên tiến trình HOẶC tiêu đề cửa sổ (tab trình duyệt). */
export const DEFAULT_WATCH: readonly string[] = [
  'Zalo', 'Messenger', 'Facebook', 'Discord', 'Telegram', 'Instagram', 'TikTok', 'YouTube',
  'ChatGPT', 'Gemini', 'Copilot', 'Claude', 'DeepSeek', 'Perplexity', 'Grok',
  'UltraViewer', 'TeamViewer', 'AnyDesk',
  'Steam', 'Liên Minh', 'League of Legends', 'Netflix',
];

export const WATCH_STORAGE_KEY = 'labmaster.appWatch';
export const MAX_WATCH = 60;

/** Chuẩn hóa danh sách nhập tay: tách theo dấu phẩy / xuống dòng, bỏ trống + trùng (không phân biệt hoa thường, dấu), tối đa 60. */
export function parseWatchList(text: string): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of text.split(/[,\n;]/)) {
    const w = raw.trim().replace(/\s+/g, ' ').slice(0, 40);
    const k = fold(w);
    if (!w || k.length < 2 || seen.has(k)) continue;
    seen.add(k);
    out.push(w);
    if (out.length >= MAX_WATCH) break;
  }
  return out;
}

export function loadWatchList(storage: Pick<Storage, 'getItem'> | undefined = globalThis.localStorage): string[] {
  try {
    const raw = storage?.getItem(WATCH_STORAGE_KEY);
    if (raw == null) return [...DEFAULT_WATCH];
    const v = JSON.parse(raw);
    return Array.isArray(v) ? parseWatchList(v.filter((x) => typeof x === 'string').join('\n')) : [...DEFAULT_WATCH];
  } catch {
    return [...DEFAULT_WATCH];
  }
}

export function saveWatchList(list: string[], storage: Pick<Storage, 'setItem'> | undefined = globalThis.localStorage): void {
  try {
    storage?.setItem(WATCH_STORAGE_KEY, JSON.stringify(list));
  } catch {
    /* bộ nhớ đầy / bị chặn – chỉ mất ghi nhớ */
  }
}

/** Từ khóa đầu tiên khớp ứng dụng đang dùng (tên tiến trình bỏ `.exe`, tên thân thiện hoặc tiêu đề cửa sổ); null = không khớp. */
export function watchHit(app: { process: string; title?: string | null } | null | undefined, list: readonly string[]): string | null {
  if (!app?.process || !list.length) return null;
  const proc = fold(app.process.replace(/\.exe$/i, ''));
  const friendly = fold(friendlyAppName(app.process));
  const title = fold(app.title ?? '');
  for (const w of list) {
    const k = fold(w);
    if (!k) continue;
    if (proc.includes(k.replace(/\s+/g, '')) || friendly.includes(k) || title.includes(k)) return w;
  }
  return null;
}

/** v1.22: ứng dụng đang mở đầu tiên (phía trước trước) khớp danh sách; null = không có. */
export function watchMatch(c: Computer, list: readonly string[]): { word: string; app: ActiveApp } | null {
  for (const a of appsOf(c)) {
    const word = watchHit(a, list);
    if (word) return { word, app: a as ActiveApp };
  }
  return null;
}

/** computerId → từ khóa khớp (xét MỌI ứng dụng đang mở – v1.22), chỉ máy đang bật (không ngoại tuyến). */
export function watchHits(computers: readonly Computer[], list: readonly string[]): Map<number, string> {
  const out = new Map<number, string>();
  for (const c of computers) {
    const m = watchMatch(c, list);
    if (m) out.set(c.id, m.word);
  }
  return out;
}

/** Danh sách cần để ý dùng chung (Dashboard sửa, thẻ máy tô đỏ ứng dụng khớp). */
export const useWatchList = create<{ list: string[]; set: (l: string[]) => void }>((set) => ({
  list: loadWatchList(),
  set: (l) => {
    saveWatchList(l);
    set({ list: l });
  },
}));

export interface AppGroup {
  /** Tên thân thiện (khóa nhóm); "Không rõ" = máy chưa báo ứng dụng (Agent cũ / màn hình khóa). */
  label: string;
  ids: number[];
  /** Khác số đông: nhóm nhỏ (≤ 10% số máy, tối thiểu 1) khi có nhóm khác đông hơn hẳn (≥ 3 máy). */
  rare: boolean;
  /** Ứng dụng của nhóm khớp danh sách cần để ý. */
  watched: boolean;
}

export const UNKNOWN_APP = 'Không rõ';

/**
 * Gom máy đang bật theo ứng dụng đang MỞ (v1.22: mọi cửa sổ trên màn hình – 1 máy có thể ở nhiều nhóm); nhóm khớp danh
 * sách → đầu, rồi nhóm hiếm, rồi đông → ít, cùng số theo tên.
 */
export function groupByApp(computers: readonly Computer[], list: readonly string[] = []): AppGroup[] {
  const map = new Map<string, number[]>();
  const hot = new Set<string>();
  let online = 0;
  for (const c of computers) {
    if (c.status === 'OFFLINE') continue;
    online++;
    const apps = appsOf(c);
    const labels = new Set<string>();
    for (const a of apps) {
      const label = friendlyAppName(a.process);
      labels.add(label);
      if (watchHit(a, list)) hot.add(label);
    }
    if (!labels.size) labels.add(UNKNOWN_APP);
    for (const label of labels) {
      const arr = map.get(label);
      if (arr) arr.push(c.id);
      else map.set(label, [c.id]);
    }
  }
  const biggest = Math.max(0, ...[...map.values()].map((v) => v.length));
  const rareMax = Math.max(1, Math.floor(online * 0.1));
  const groups = [...map.entries()].map(([label, ids]) => ({
    label,
    ids,
    rare: label !== UNKNOWN_APP && biggest >= 3 && ids.length < biggest && ids.length <= rareMax,
    watched: hot.has(label),
  }));
  const rank = (g: AppGroup) => (g.watched ? 0 : g.rare ? 1 : 2);
  return groups.sort((a, b) => rank(a) - rank(b) || b.ids.length - a.ids.length || a.label.localeCompare(b.label, 'vi'));
}
