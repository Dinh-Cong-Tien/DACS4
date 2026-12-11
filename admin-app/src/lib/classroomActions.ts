// v1.19 – Chạy chương trình / mở trang web & Gửi file (docs/03 Mục 22, docs/06 Mục 18). Hàm thuần, có test.
import type { LaunchKind } from '../api/types';

export const LAUNCH_MAX_URL = 2000;
export const LAUNCH_MAX_PROGRAM = 260;
export const LAUNCH_MAX_ARGS = 500;

/** Chương trình / thư mục hay dùng – gõ như ô Run (Win+R) của Windows. */
export const PROGRAM_PRESETS: { label: string; target: string; args?: string }[] = [
  { label: 'Notepad', target: 'notepad' },
  { label: 'Máy tính', target: 'calc' },
  { label: 'Paint', target: 'mspaint' },
  { label: 'Word', target: 'winword' },
  { label: 'Excel', target: 'excel' },
  { label: 'PowerPoint', target: 'powerpnt' },
  { label: 'VS Code', target: 'code' },
  { label: 'Command Prompt', target: 'cmd' },
  { label: 'Thư mục Bài tập', target: '%USERPROFILE%\\Desktop\\BaiTap' },
  { label: 'Thư mục Tài liệu', target: '%USERPROFILE%\\Desktop\\TaiLieu' },
];

/**
 * Chuẩn hóa địa chỉ web người dùng gõ: bỏ khoảng trắng, thiếu giao thức mà trông như tên miền / IP
 * ("lms.vku.udn.vn", "10.0.0.5:8080/de") → thêm "https://" (IP / localhost → "http://").
 */
export function normalizeUrl(raw: string): string {
  const s = raw.trim();
  if (!s || /^[a-z][a-z0-9+.-]*:\/\//i.test(s)) return s;
  if (/^(localhost|\d{1,3}(\.\d{1,3}){3})(:\d+)?(\/|$)/i.test(s)) return `http://${s}`;
  if (/^[^\s/:]+\.[^\s/:]+/.test(s)) return `https://${s}`;
  return s;
}

/** Giống kiểm tra của Server (ClassroomActionService.validateLaunch) – trả câu lỗi hoặc null. */
export function launchError(kind: LaunchKind, target: string, args = ''): string | null {
  const t = target.trim();
  if (!t) return kind === 'URL' ? 'Nhập địa chỉ trang web' : 'Nhập tên hoặc đường dẫn chương trình';
  // eslint-disable-next-line no-control-regex
  const control = /[\u0000-\u001f\u007f]/;
  if (control.test(t)) return 'Có ký tự không hợp lệ';
  if (kind === 'URL') {
    if (t.length > LAUNCH_MAX_URL) return `Địa chỉ tối đa ${LAUNCH_MAX_URL} ký tự`;
    try {
      const u = new URL(t);
      if ((u.protocol !== 'http:' && u.protocol !== 'https:') || !u.hostname) throw new Error('scheme');
    } catch {
      return 'Địa chỉ phải bắt đầu bằng http:// hoặc https://';
    }
    return null;
  }
  if (t.length > LAUNCH_MAX_PROGRAM) return `Đường dẫn tối đa ${LAUNCH_MAX_PROGRAM} ký tự`;
  if (t.includes('"')) return 'Đường dẫn không được chứa dấu "';
  if (args.trim().length > LAUNCH_MAX_ARGS) return `Tham số tối đa ${LAUNCH_MAX_ARGS} ký tự`;
  if (control.test(args)) return 'Tham số không được xuống dòng';
  return null;
}

/** Trạng thái 1 máy trong bảng kết quả. */
export type RowState = 'PENDING' | 'OK' | 'FAILED' | 'NO_REPLY';
export interface ResultRow {
  computerId: number;
  name: string;
  state: RowState;
  detail: string | null;
}

/** Hàng chờ → kết quả từ sự kiện. Máy không nằm trong `dispatched` bị bỏ qua (sự kiện lạ / trễ của lượt khác). */
export function applyResult(rows: ResultRow[], computerId: number, ok: boolean, detail: string | null): ResultRow[] {
  let changed = false;
  const next = rows.map((r) => {
    if (r.computerId !== computerId || (r.state !== 'PENDING' && r.state !== 'NO_REPLY')) return r;
    changed = true;
    return { ...r, state: ok ? ('OK' as const) : ('FAILED' as const), detail: ok ? null : detail };
  });
  return changed ? next : rows;
}

/** Hết thời gian chờ: máy còn PENDING → NO_REPLY (vẫn nhận kết quả đến muộn). */
export function markNoReply(rows: ResultRow[]): ResultRow[] {
  return rows.some((r) => r.state === 'PENDING') ? rows.map((r) => (r.state === 'PENDING' ? { ...r, state: 'NO_REPLY' as const } : r)) : rows;
}

export function tally(rows: ResultRow[]): { ok: number; failed: number; pending: number; noReply: number; total: number } {
  const c = { ok: 0, failed: 0, pending: 0, noReply: 0, total: rows.length };
  for (const r of rows) {
    if (r.state === 'OK') c.ok++;
    else if (r.state === 'FAILED') c.failed++;
    else if (r.state === 'PENDING') c.pending++;
    else c.noReply++;
  }
  return c;
}

// ================================================================== v1.19+: gửi nhiều file một lần

/** Tối đa số file mỗi lần gửi (mỗi file vẫn ≤ 50 MB, gửi lần lượt). */
export const SEND_FILE_MAX_COUNT = 10;

/** 1 file đã tải lên Server và gửi tới các máy. */
export interface FileSend {
  transferId: string;
  fileName: string;
  dispatched: number[];
}

/** transferId → computerId → kết quả FILE_STATUS. */
export type FileStates = Record<string, Record<number, { ok: boolean; detail: string | null }>>;

export function setFileState(states: FileStates, transferId: string, computerId: number, ok: boolean, detail: string | null): FileStates {
  const cur = states[transferId];
  if (cur?.[computerId]) return states; // kết quả đầu tiên là kết quả cuối
  return { ...states, [transferId]: { ...cur, [computerId]: { ok, detail } } };
}

/**
 * Gộp kết quả nhiều file thành 1 dòng / máy: lỗi bất kỳ file → FAILED ("tên file: lý do");
 * nhận đủ → OK (detail "3 file" khi > 1); chưa đủ → PENDING ("Đã nhận 1/3 file") hoặc NO_REPLY khi hết giờ.
 */
export function fileRows(sends: FileSend[], states: FileStates, names: Map<number, string>, timedOut: boolean): ResultRow[] {
  const order: number[] = [];
  for (const s of sends) for (const id of s.dispatched) if (!order.includes(id)) order.push(id);
  return order.map((id) => {
    const mine = sends.filter((s) => s.dispatched.includes(id));
    const results = mine.map((s) => ({ s, r: states[s.transferId]?.[id] }));
    const failed = results.filter((x) => x.r && !x.r.ok);
    const done = results.filter((x) => x.r).length;
    const name = names.get(id) ?? `#${id}`;
    if (failed.length) {
      const first = `${failed[0].s.fileName}: ${failed[0].r!.detail || 'Lỗi'}`;
      return { computerId: id, name, state: 'FAILED', detail: failed.length > 1 ? `${first} (+${failed.length - 1} file lỗi)` : mine.length > 1 ? first : failed[0].r!.detail };
    }
    if (done === mine.length) return { computerId: id, name, state: 'OK', detail: mine.length > 1 ? `${mine.length} file` : null };
    return { computerId: id, name, state: timedOut ? 'NO_REPLY' : 'PENDING', detail: mine.length > 1 ? `Đã nhận ${done}/${mine.length} file` : null };
  });
}

/** Lỗi chọn file (null = gửi được). */
export function filesError(files: { name: string; size: number }[], maxBytes: number): string | null {
  if (!files.length) return null;
  if (files.length > SEND_FILE_MAX_COUNT) return `Tối đa ${SEND_FILE_MAX_COUNT} file mỗi lần`;
  const big = files.find((f) => f.size > maxBytes);
  if (big) return `“${big.name}” lớn hơn 50 MB – hãy nén lại hoặc chia nhỏ.`;
  const empty = files.find((f) => f.size === 0);
  if (empty) return `“${empty.name}” rỗng (0 byte).`;
  return null;
}

/** Thêm file mới chọn vào danh sách, bỏ file trùng (cùng tên + cỡ + thời gian sửa). */
export function mergeFiles<T extends { name: string; size: number; lastModified: number }>(cur: T[], added: T[]): T[] {
  const key = (f: T) => `${f.name}|${f.size}|${f.lastModified}`;
  const seen = new Set(cur.map(key));
  const out = [...cur];
  for (const f of added) {
    if (!seen.has(key(f))) {
      seen.add(key(f));
      out.push(f);
    }
  }
  return out;
}

// ================================================================== v1.19+: lệnh mở hay dùng (theo tài khoản, lưu trên máy)

export interface SavedLaunch {
  kind: LaunchKind;
  target: string;
  args: string;
  pinned: boolean;
  /** epoch ms lần dùng gần nhất */
  usedAt: number;
}

export const SAVED_LAUNCH_MAX_RECENT = 6;
export const SAVED_LAUNCH_MAX_PINNED = 12;
const savedKey = (username: string) => `labmaster.launch.saved.${username}`;
const same = (a: { kind: LaunchKind; target: string; args: string }, b: { kind: LaunchKind; target: string; args: string }) =>
  a.kind === b.kind && a.target.toLowerCase() === b.target.toLowerCase() && a.args === b.args;

/** Ghim trước (theo thời gian ghim/dùng), rồi gần đây; cắt bớt mục chưa ghim cũ nhất. */
export function normalizeSaved(list: SavedLaunch[]): SavedLaunch[] {
  const pinned = list.filter((x) => x.pinned).sort((a, b) => b.usedAt - a.usedAt).slice(0, SAVED_LAUNCH_MAX_PINNED);
  const recent = list.filter((x) => !x.pinned).sort((a, b) => b.usedAt - a.usedAt).slice(0, SAVED_LAUNCH_MAX_RECENT);
  return [...pinned, ...recent];
}

/** Ghi nhận 1 lần chạy: đã có → cập nhật thời gian (giữ ghim); chưa có → thêm vào "gần đây". */
export function recordLaunch(list: SavedLaunch[], item: { kind: LaunchKind; target: string; args: string }, now: number): SavedLaunch[] {
  const found = list.find((x) => same(x, item));
  const rest = list.filter((x) => x !== found);
  return normalizeSaved([...rest, { ...item, pinned: found?.pinned ?? false, usedAt: now }]);
}

export function togglePin(list: SavedLaunch[], item: SavedLaunch): SavedLaunch[] {
  return normalizeSaved(list.map((x) => (same(x, item) ? { ...x, pinned: !x.pinned } : x)));
}

export function removeSaved(list: SavedLaunch[], item: SavedLaunch): SavedLaunch[] {
  return list.filter((x) => !same(x, item));
}

export function loadSaved(username: string | undefined, storage: Pick<Storage, 'getItem'> = localStorage): SavedLaunch[] {
  if (!username) return [];
  try {
    const raw = JSON.parse(storage.getItem(savedKey(username)) ?? '[]');
    if (!Array.isArray(raw)) return [];
    return normalizeSaved(
      raw
        .filter((x) => x && (x.kind === 'URL' || x.kind === 'PROGRAM') && typeof x.target === 'string' && x.target.trim())
        .map((x) => ({ kind: x.kind, target: x.target, args: typeof x.args === 'string' ? x.args : '', pinned: !!x.pinned, usedAt: Number(x.usedAt) || 0 })),
    );
  } catch {
    return [];
  }
}

export function storeSaved(username: string | undefined, list: SavedLaunch[], storage: Pick<Storage, 'setItem'> = localStorage) {
  if (!username) return;
  try {
    storage.setItem(savedKey(username), JSON.stringify(list));
  } catch {
    /* đầy bộ nhớ / bị chặn → bỏ qua */
  }
}

/** Nhãn ngắn cho chip: tên miền + đường dẫn (URL) hoặc tên file chương trình. */
export function savedLabel(x: { kind: LaunchKind; target: string; args: string }): string {
  if (x.kind === 'URL') {
    try {
      const u = new URL(x.target);
      const p = u.pathname === '/' ? '' : u.pathname;
      const s = u.host + p;
      return s.length > 36 ? `${s.slice(0, 35)}…` : s;
    } catch {
      return x.target;
    }
  }
  const base = x.target.split(/[\\/]/).filter(Boolean).pop() ?? x.target;
  const s = x.args ? `${base} ${x.args}` : base;
  return s.length > 36 ? `${s.slice(0, 35)}…` : s;
}
