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
}

/** Bộ mẫu – KHÔNG có javaw.exe (IDE Java dùng). */
export const APP_PRESETS: AppPreset[] = [
  { key: 'social', label: 'Mạng xã hội & chat', apps: ['zalo.exe', 'discord.exe', 'telegram.exe', 'messenger.exe', 'skype.exe', 'slack.exe'] },
  {
    key: 'games',
    label: 'Game',
    apps: ['steam.exe', 'epicgameslauncher.exe', 'riotclientservices.exe', 'leagueclient.exe', 'valorant.exe', 'robloxplayerbeta.exe', 'minecraft.exe'],
  },
  { key: 'browsers', label: 'Trình duyệt', apps: ['chrome.exe', 'msedge.exe', 'firefox.exe', 'opera.exe', 'brave.exe', 'coccoc.exe'] },
  {
    key: 'dev',
    label: 'Lập trình',
    apps: ['code.exe', 'devenv.exe', 'idea64.exe', 'pycharm64.exe', 'eclipse.exe', 'netbeans64.exe', 'notepad++.exe', 'cmd.exe', 'windowsterminal.exe', 'powershell.exe'],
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
