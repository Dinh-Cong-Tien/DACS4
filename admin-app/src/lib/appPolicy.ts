// Chế độ tập trung (v1.6 F5): chuẩn hóa tên ứng dụng, bộ mẫu, nhãn – hàm thuần.
import type { AppPolicy, AppPolicyMode } from '../api/types';

/** docs/01 Mục 3 (APP_POLICY): tên file thực thi chữ thường, đuôi .exe. */
export const PROCESS_NAME_RE = /^[a-z0-9._+ -]{1,60}\.exe$/;
export const MAX_PROCESSES = 200;
export const POLICY_MESSAGE_MAX = 200;
/** Badge "vừa bị chặn ứng dụng" trên thẻ máy / ô sơ đồ. */
export const RECENT_BLOCK_MS = 10 * 60_000;

/**
 * Chuẩn hóa 1 tên như Server: trim, chữ thường, bỏ đường dẫn, tự thêm ".exe" nếu thiếu.
 * Sai định dạng → null.
 */
export function normalizeAppName(raw: string): string | null {
  let s = raw.trim().toLowerCase();
  if (!s) return null;
  s = s.replace(/^["']|["']$/g, '');
  const slash = Math.max(s.lastIndexOf('\\'), s.lastIndexOf('/'));
  if (slash >= 0) s = s.slice(slash + 1);
  s = s.trim();
  if (!s) return null;
  if (!s.endsWith('.exe')) s += '.exe';
  return PROCESS_NAME_RE.test(s) ? s : null;
}

/** Tách ô nhập tự do (dấu phẩy, chấm phẩy, xuống dòng) → tên hợp lệ (bỏ trùng) + mục sai. */
export function parseAppList(text: string): { valid: string[]; invalid: string[] } {
  const valid: string[] = [];
  const invalid: string[] = [];
  for (const part of text.split(/[,;\n\r]+/)) {
    if (!part.trim()) continue;
    const n = normalizeAppName(part);
    if (n) {
      if (!valid.includes(n)) valid.push(n);
    } else invalid.push(part.trim());
  }
  return { valid, invalid };
}

/** Gộp danh sách (giữ thứ tự, bỏ trùng, tối đa 200). */
export function mergeApps(list: string[], add: string[]): string[] {
  const out = [...list];
  for (const a of add) {
    const n = normalizeAppName(a);
    if (n && !out.includes(n)) out.push(n);
  }
  return out.slice(0, MAX_PROCESSES);
}

export interface AppPreset {
  key: string;
  label: string;
  apps: string[];
  /** Gợi ý dùng (tooltip). */
  hint?: string;
}

/**
 * Mẫu soạn sẵn (v1.13, docs/06 Mục 11) – bấm để thêm nhanh vào danh sách (bấm lần nữa = bỏ ra). KHÔNG có javaw.exe
 * (IDE Java dùng). Tên đã chuẩn hóa chữ thường như Server.
 */
export const APP_PRESETS: AppPreset[] = [
  {
    key: 'dev',
    label: 'Lập trình',
    apps: [
      'code.exe',
      'devenv.exe',
      'idea64.exe',
      'pycharm64.exe',
      'eclipse.exe',
      'codeblocks.exe',
      'devcpp.exe',
      'netbeans64.exe',
      'sublime_text.exe',
      'notepad++.exe',
      'windowsterminal.exe',
      'cmd.exe',
      'powershell.exe',
    ],
  },
  { key: 'browsers', label: 'Trình duyệt', apps: ['chrome.exe', 'msedge.exe', 'firefox.exe'] },
  { key: 'office', label: 'Văn phòng', apps: ['winword.exe', 'excel.exe', 'powerpnt.exe', 'acrord32.exe'] },
  {
    key: 'social',
    label: 'Mạng xã hội / game',
    hint: 'Gợi ý cho chế độ Chặn danh sách',
    apps: ['zalo.exe', 'discord.exe', 'telegram.exe', 'messenger.exe', 'steam.exe', 'epicgameslauncher.exe', 'riotclientservices.exe', 'leagueclient.exe'],
  },
];

/** Bộ mẫu đã có đủ trong danh sách chưa (chip hiện dấu ✓, bấm lần nữa = bỏ ra). */
export const presetApplied = (list: string[], p: AppPreset) => p.apps.every((a) => list.includes(a));
export const removeApps = (list: string[], remove: string[]) => list.filter((a) => !remove.includes(a));

/** Bật/tắt 1 bộ mẫu. */
export function togglePreset(list: string[], p: AppPreset): string[] {
  return presetApplied(list, p) ? removeApps(list, p.apps) : mergeApps(list, p.apps);
}

export const MODE_LABEL: Record<AppPolicyMode, string> = {
  OFF: 'Tắt',
  BLACKLIST: 'Chặn danh sách',
  WHITELIST: 'Chỉ cho phép danh sách',
};

/** Nhãn nút trên header: "Đang chặn 6 ứng dụng" / "Chỉ cho phép 4 ứng dụng"; OFF → null. */
export function policyLabel(p: Pick<AppPolicy, 'mode' | 'processes'> | null | undefined): string | null {
  if (!p || p.mode === 'OFF') return null;
  const n = p.processes.length;
  return p.mode === 'BLACKLIST' ? `Đang chặn ${n} ứng dụng` : `Chỉ cho phép ${n} ứng dụng`;
}

/** Kiểm tra form chính sách – cùng quy tắc với Server (WHITELIST rỗng → lỗi). */
export function policyError(p: Pick<AppPolicy, 'mode' | 'processes' | 'message'>): string | null {
  if (p.mode === 'WHITELIST' && p.processes.length === 0) return 'Chế độ "Chỉ cho phép" cần ít nhất một ứng dụng được phép.';
  if (p.mode === 'BLACKLIST' && p.processes.length === 0) return 'Thêm ít nhất một ứng dụng cần chặn.';
  if (p.processes.length > MAX_PROCESSES) return `Tối đa ${MAX_PROCESSES} ứng dụng.`;
  if ((p.message ?? '').length > POLICY_MESSAGE_MAX) return `Lời nhắn tối đa ${POLICY_MESSAGE_MAX} ký tự.`;
  return null;
}

export const isRecentBlock = (at: number | undefined, now: number) => at != null && now - at < RECENT_BLOCK_MS;

// ------------------------------------------------------------------ v1.13: ngoại lệ theo máy (docs/03 Mục 18.6)

export const EXCEPTIONS_MAX = 100;
export const EXCEPTION_APPS_MAX = 50;
export const EXCEPTION_NOTE_MAX = 100; // = VARCHAR(100) của app_policy_exceptions.note (docs/02) – Server trả 400 nếu dài hơn

export interface ExceptionDraft {
  computerId: number;
  computerName?: string | null;
  /** Rỗng = miễn hoàn toàn. */
  extraProcesses: string[];
  note: string | null;
}

/** "Miễn hoàn toàn" / "Cho phép thêm 2 ứng dụng" (BLACKLIST: "Không chặn 2 ứng dụng"). */
export function exceptionLabel(e: Pick<ExceptionDraft, 'extraProcesses'>, mode?: AppPolicyMode): string {
  const n = e.extraProcesses.length;
  if (!n) return 'Miễn hoàn toàn';
  return mode === 'BLACKLIST' ? `Không chặn ${n} ứng dụng` : `Cho phép thêm ${n} ứng dụng`;
}

/** Thêm / thay ngoại lệ của 1 máy (giữ thứ tự, máy mới ở cuối). */
export function upsertException(list: ExceptionDraft[], e: ExceptionDraft): ExceptionDraft[] {
  const i = list.findIndex((x) => x.computerId === e.computerId);
  if (i < 0) return [...list, e];
  const out = [...list];
  out[i] = e;
  return out;
}

export const removeException = (list: ExceptionDraft[], computerId: number) => list.filter((x) => x.computerId !== computerId);

/** Chuẩn hóa để gửi PUT 18.6 (ghi chú rỗng → null). */
export function exceptionsPayload(list: ExceptionDraft[]): { computerId: number; extraProcesses: string[]; note: string | null }[] {
  return list.map((e) => ({ computerId: e.computerId, extraProcesses: [...e.extraProcesses], note: e.note?.trim() || null }));
}

/** So sánh 2 danh sách ngoại lệ (không tính thứ tự máy) – để biết có cần gửi PUT không. */
export function exceptionsEqual(a: ExceptionDraft[], b: ExceptionDraft[]): boolean {
  if (a.length !== b.length) return false;
  const key = (l: ExceptionDraft[]) =>
    JSON.stringify(
      exceptionsPayload(l)
        .map((e) => ({ ...e, extraProcesses: [...e.extraProcesses].sort() }))
        .sort((x, y) => x.computerId - y.computerId),
    );
  return key(a) === key(b);
}

/** Lỗi của 1 ngoại lệ (null = hợp lệ). `exempt=false` mà danh sách rỗng → nhắc chọn "Miễn hoàn toàn". */
export function exceptionError(e: ExceptionDraft, exempt: boolean): string | null {
  if (!exempt && !e.extraProcesses.length) return 'Thêm ít nhất một ứng dụng, hoặc chọn "Miễn hoàn toàn".';
  if (e.extraProcesses.length > EXCEPTION_APPS_MAX) return `Mỗi máy tối đa ${EXCEPTION_APPS_MAX} ứng dụng.`;
  if ((e.note ?? '').length > EXCEPTION_NOTE_MAX) return `Ghi chú tối đa ${EXCEPTION_NOTE_MAX} ký tự.`;
  return null;
}

/** Chính sách hiệu lực của 1 máy (giống Server): OFF / miễn → OFF; BLACKLIST trừ, WHITELIST cộng `extraProcesses`. */
export function effectivePolicy(
  p: Pick<AppPolicy, 'mode' | 'processes'>,
  e: Pick<ExceptionDraft, 'extraProcesses'> | null | undefined,
): Pick<AppPolicy, 'mode' | 'processes'> {
  if (p.mode === 'OFF') return { mode: 'OFF', processes: [] };
  if (!e) return { mode: p.mode, processes: p.processes };
  if (!e.extraProcesses.length) return { mode: 'OFF', processes: [] };
  return p.mode === 'BLACKLIST'
    ? { mode: 'BLACKLIST', processes: removeApps(p.processes, e.extraProcesses) }
    : { mode: 'WHITELIST', processes: mergeApps(p.processes, e.extraProcesses) };
}
