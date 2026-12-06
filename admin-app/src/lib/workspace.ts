// v1.10 – Bài tập thực hành (docs/06 Mục 8, docs/03 Mục 15): hàm thuần cho trang Bài tập (định dạng, đồng hồ, gộp realtime).
import type { WorkspaceRow, WorkspaceRowState, WorkspaceStatus } from '../api/types';
import { fmtCountdown } from './format';

type Tone = 'ok' | 'warn' | 'crit' | 'info' | 'accent' | 'muted';

/** Giới hạn nguồn đề (docs/03 15.1) – main process cũng kiểm khi đọc thư mục / file zip. */
export const WS_MAX_FILES = 2000;
export const WS_MAX_BYTES = 50 * 1024 * 1024;
export const WS_TITLE_MAX = 100;
export const WS_MINUTES_MAX = 600;
export const WS_EXTEND_OPTIONS = [5, 10, 15] as const;

export const WS_STATUS_LABEL: Record<WorkspaceStatus, string> = {
  DRAFT: 'Chưa phát',
  RUNNING: 'Đang làm bài',
  COLLECTING: 'Đang thu bài',
  CLOSED: 'Đã kết thúc',
};
export const WS_STATUS_TONE: Record<WorkspaceStatus, Tone> = { DRAFT: 'muted', RUNNING: 'ok', COLLECTING: 'warn', CLOSED: 'accent' };

/** Nhãn trạng thái từng máy: null (chưa phát tới máy) và SENT (đã gửi, chưa tải xong) đều là "Chưa nhận". */
export function rowStateLabel(state: WorkspaceRowState | null | undefined): { label: string; tone: Tone } {
  switch (state) {
    case 'READY':
      return { label: 'Đã nhận đề', tone: 'info' };
    case 'DOWNLOAD_FAILED':
      return { label: 'Lỗi nhận đề', tone: 'crit' };
    case 'SUBMITTED':
      return { label: 'Đã nộp', tone: 'ok' };
    case 'SUBMIT_FAILED':
      return { label: 'Nộp lỗi', tone: 'crit' };
    default:
      return { label: 'Chưa nhận', tone: 'muted' };
  }
}

/** Dung lượng: 512 → "512 B", 1536 → "1,5 KB", 3 400 000 → "3,2 MB"; thiếu → "—". */
export function fmtBytes(n: number | null | undefined): string {
  if (typeof n !== 'number' || !Number.isFinite(n) || n < 0) return '—';
  if (n < 1024) return `${Math.round(n)} B`;
  const units = ['KB', 'MB', 'GB'];
  let v = n / 1024;
  let i = 0;
  while (v >= 1024 && i < units.length - 1) {
    v /= 1024;
    i++;
  }
  const s = v >= 100 ? String(Math.round(v)) : (Math.round(v * 10) / 10).toString();
  return `${s.replace('.', ',')} ${units[i]}`;
}

/** Độ lệch đồng hồ Server − máy này (ms), đo lúc nhận chi tiết. ISO không hợp lệ → 0. */
export function clockOffset(serverNow: string | null | undefined, clientNow: number): number {
  const t = serverNow ? new Date(serverNow).getTime() : NaN;
  return Number.isFinite(t) ? t - clientNow : 0;
}

/** Số phút trễ (làm tròn lên) từ số giây; ≤ 0 → 0. */
export const lateMinutes = (lateSeconds: number | null | undefined): number =>
  typeof lateSeconds === 'number' && lateSeconds > 0 ? Math.ceil(lateSeconds / 60) : 0;

export interface DeadlineInfo {
  /** Giây còn lại (âm = đã quá hạn). */
  remainingSec: number;
  overdue: boolean;
  /** Đã quá hạn bao nhiêu phút (làm tròn lên); chưa quá hạn = 0. */
  lateMinutes: number;
  /** "12:34" / "1:02:03" hoặc "Đã hết giờ · trễ N phút". */
  text: string;
}

/** Đồng hồ đếm ngược tới `deadlineAt` theo giờ Server (`offsetMs` = Server − máy này). */
export function deadlineInfo(deadlineAt: string | null | undefined, offsetMs: number, clientNow: number): DeadlineInfo | null {
  const d = deadlineAt ? new Date(deadlineAt).getTime() : NaN;
  if (!Number.isFinite(d)) return null;
  const remainingSec = (d - (clientNow + offsetMs)) / 1000;
  const overdue = remainingSec <= 0;
  const late = overdue ? Math.max(1, Math.ceil(-remainingSec / 60)) : 0;
  return { remainingSec, overdue, lateMinutes: late, text: overdue ? `Đã hết giờ · trễ ${late} phút` : fmtCountdown(Math.ceil(remainingSec)) };
}

const byName = (a: WorkspaceRow, b: WorkspaceRow) => a.computerName.localeCompare(b.computerName, 'vi', { numeric: true });

/** Sắp theo tên máy (LAB01-PC2 trước LAB01-PC10). */
export const sortRows = (rows: WorkspaceRow[]): WorkspaceRow[] => [...rows].sort(byName);

/** Gộp 1 dòng realtime vào bảng (theo computerId, idempotent), giữ thứ tự theo tên máy. */
export function mergeRow(rows: WorkspaceRow[], row: WorkspaceRow): WorkspaceRow[] {
  const i = rows.findIndex((r) => r.computerId === row.computerId);
  if (i < 0) return sortRows([...rows, row]);
  const next = rows.slice();
  next[i] = row;
  return next;
}

/** Đếm theo trạng thái (tính lại từ bảng để header khớp ngay với dòng realtime). */
export function rowCounts(rows: WorkspaceRow[]) {
  let received = 0;
  let submitted = 0;
  let failed = 0;
  for (const r of rows) {
    if (r.state === 'SUBMITTED') submitted++;
    if (r.state === 'READY' || r.state === 'SUBMITTED' || r.state === 'SUBMIT_FAILED') received++;
    if (r.state === 'DOWNLOAD_FAILED' || r.state === 'SUBMIT_FAILED') failed++;
  }
  return { total: rows.length, received, submitted, failed, missing: rows.length - submitted };
}

/** Bỏ dấu tiếng Việt, ký tự ngoài [A-Za-z0-9 ._-] → "_", ≤ `max` ký tự (cùng quy tắc tên file của Server, docs/03 15.5). */
export function safeName(s: string, max = 40): string {
  const out = s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .replace(/[^A-Za-z0-9 ._-]/g, '_')
    .trim()
    .slice(0, max)
    .replace(/^[ .]+|[ .]+$/g, '');
  return out || 'BaiTap';
}

const pad = (n: number) => String(n).padStart(2, '0');

/** Thư mục "Tải tất cả bài nộp": `<TenBai>_<yyyyMMdd-HHmm>` (docs/06 Mục 8). */
export function saveAllFolderName(title: string, d = new Date()): string {
  return `${safeName(title)}_${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}`;
}

/** Tên file từ header Content-Disposition (ưu tiên `filename*=UTF-8''…`); không có → null. */
export function contentDispositionFileName(header: string | null | undefined): string | null {
  if (!header) return null;
  const star = /filename\*\s*=\s*(?:UTF-8|utf-8)''([^;]+)/.exec(header);
  if (star) {
    try {
      return decodeURIComponent(star[1].trim().replace(/^"|"$/g, '')) || null;
    } catch {
      /* rơi xuống filename= */
    }
  }
  const plain = /filename\s*=\s*("([^"]*)"|[^;]+)/.exec(header);
  const v = plain ? (plain[2] ?? plain[1]).trim() : '';
  return v || null;
}

export interface WorkspaceFormInput {
  title: string;
  minutes: string;
  hasSource: boolean;
}

/** Kiểm form "Tạo bài tập" (docs/03 15.1): tên 1–100 ký tự, thời gian 1–600 phút (số nguyên), phải có nguồn đề. */
export function validateWorkspaceForm(f: WorkspaceFormInput): string[] {
  const issues: string[] = [];
  const t = f.title.trim();
  if (!t) issues.push('Nhập tên bài tập.');
  else if (t.length > WS_TITLE_MAX) issues.push(`Tên bài tập tối đa ${WS_TITLE_MAX} ký tự.`);
  const m = Number(f.minutes);
  if (!f.minutes.trim() || !Number.isInteger(m) || m < 1 || m > WS_MINUTES_MAX) issues.push(`Thời gian làm bài là số phút nguyên từ 1 đến ${WS_MINUTES_MAX}.`);
  if (!f.hasSource) issues.push('Chọn thư mục hoặc file .zip chứa đề.');
  return issues;
}

/** Gợi ý tên bài từ tên thư mục / file zip ("Lab_3-DSLK.zip" → "Lab 3 DSLK"). */
export const titleFromSource = (name: string) =>
  name
    .replace(/\.zip$/i, '')
    .replace(/[_-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, WS_TITLE_MAX);
