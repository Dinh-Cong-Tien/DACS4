// Hẹn giờ tự động (v1.6 F3): nhãn hành động, định dạng lặp lại, lần chạy tới, kiểm tra form – hàm thuần.
import type { Schedule, ScheduleAction, ScheduleInput } from '../api/types';
import { getTerms } from '../store/termsStore';

/** 1 = T2 … 7 = CN (khớp JSON của Server). */
export const DAYS = [1, 2, 3, 4, 5, 6, 7] as const;
export const DAY_SHORT: Record<number, string> = { 1: 'T2', 2: 'T3', 3: 'T4', 4: 'T5', 5: 'T6', 6: 'T7', 7: 'CN' };

/** Date.getDay() (0 = CN) → 1..7 (1 = T2, 7 = CN). */
export const jsDayToDow = (d: number) => (d === 0 ? 7 : d);
/** 1..7 → bitmask DB (T2 = 1, T3 = 2 … CN = 64). Server tự đổi; dùng cho kiểm thử / hiển thị. */
export const daysToMask = (days: number[]) => days.reduce((m, d) => m | (1 << (d - 1)), 0);
export const maskToDays = (mask: number) => DAYS.filter((d) => mask & (1 << (d - 1)));

/** [1,2,3,4,5] → "T2–T6"; [1,3,5] → "T2, T4, T6"; đủ 7 ngày → "Hằng ngày". Dải liên tiếp ≥ 3 ngày gộp bằng "–". */
export function formatDays(days: number[]): string {
  const ds = [...new Set(days)].filter((d) => d >= 1 && d <= 7).sort((a, b) => a - b);
  if (!ds.length) return '—';
  if (ds.length === 7) return 'Hằng ngày';
  const parts: string[] = [];
  let i = 0;
  while (i < ds.length) {
    let j = i;
    while (j + 1 < ds.length && ds[j + 1] === ds[j] + 1) j++;
    if (j - i >= 2) parts.push(`${DAY_SHORT[ds[i]]}–${DAY_SHORT[ds[j]]}`);
    else for (let k = i; k <= j; k++) parts.push(DAY_SHORT[ds[k]]);
    i = j + 1;
  }
  return parts.join(', ');
}

const pad = (n: number) => String(n).padStart(2, '0');

/** "07:00:00" / "7:00" → "07:00". */
export function normTime(t: string): string {
  const m = /^(\d{1,2}):(\d{2})/.exec(t.trim());
  return m ? `${pad(Number(m[1]))}:${m[2]}` : t;
}

/** "2026-11-20" → "20/11" (cùng năm `now`) hoặc "20/11/2027". */
export function formatRunDate(date: string, now = new Date()): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(date);
  if (!m) return date;
  return Number(m[1]) === now.getFullYear() ? `${m[3]}/${m[2]}` : `${m[3]}/${m[2]}/${m[1]}`;
}

/** "T2–T6 07:00" hoặc "20/11 07:00". */
export function formatRecurrence(s: Pick<Schedule, 'daysOfWeek' | 'runDate' | 'runTime'>, now = new Date()): string {
  const t = normTime(s.runTime);
  if (s.runDate) return `${formatRunDate(s.runDate, now)} ${t}`;
  return `${formatDays(s.daysOfWeek ?? [])} ${t}`;
}

/** Thời điểm Server (ISO không múi giờ = giờ địa phương) → "Hôm nay 07:00" / "Ngày mai 07:00" / "T4 19/11 07:00". */
export function formatNextRun(iso: string | null | undefined, now = new Date()): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  const day0 = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const diff = Math.round((day0(d) - day0(now)) / 86_400_000);
  const hm = `${pad(d.getHours())}:${pad(d.getMinutes())}`;
  if (diff === 0) return `Hôm nay ${hm}`;
  if (diff === 1) return `Ngày mai ${hm}`;
  const dm = `${pad(d.getDate())}/${pad(d.getMonth() + 1)}`;
  return `${DAY_SHORT[jsDayToDow(d.getDay())]} ${dm}${d.getFullYear() !== now.getFullYear() ? '/' + d.getFullYear() : ''} ${hm}`;
}

export interface ActionMeta {
  label: string;
  tone: 'ok' | 'warn' | 'crit' | 'info' | 'accent' | 'muted';
  adminOnly?: boolean;
  needsExam?: boolean;
}

export const SCHEDULE_ACTIONS: Record<ScheduleAction, ActionMeta> = {
  WAKE_ON_LAN: { label: 'Bật máy (Wake-on-LAN)', tone: 'ok' },
  SHUTDOWN: { label: 'Tắt máy', tone: 'crit', adminOnly: true },
  LOCK_SCREEN: { label: 'Khóa màn hình', tone: 'warn' },
  UNLOCK_SCREEN: { label: 'Mở khóa màn hình', tone: 'ok' },
  START_EXAM: {
    get label() {
      return `Bắt đầu ${getTerms().exam}`;
    },
    tone: 'info',
    needsExam: true,
  },
  END_EXAM: {
    get label() {
      return `Kết thúc ${getTerms().exam}`;
    },
    tone: 'info',
    needsExam: true,
  },
  START_SESSION: {
    get label() {
      return `Bắt đầu ${getTerms().session}`;
    },
    tone: 'accent',
  },
  END_SESSION: {
    get label() {
      return `Kết thúc ${getTerms().session}`;
    },
    tone: 'accent',
  },
  FOCUS_ON: { label: 'Bật kiểm soát ứng dụng', tone: 'warn' },
  FOCUS_OFF: { label: 'Tắt kiểm soát ứng dụng', tone: 'muted' },
};

/** Hành động thuộc giảng dạy – ADMIN không tạo / sửa / bật tắt / chạy ngay (Server 403), chỉ xóa được. */
export const TEACHING_SCHEDULE_ACTIONS: ScheduleAction[] = ['START_EXAM', 'END_EXAM', 'START_SESSION', 'END_SESSION', 'FOCUS_ON', 'FOCUS_OFF'];
export const isTeachingScheduleAction = (a: ScheduleAction) => TEACHING_SCHEDULE_ACTIONS.includes(a);

/**
 * Hành động được chọn trong form theo vai trò: giảng viên = mọi hành động trừ SHUTDOWN (chỉ ADMIN);
 * ADMIN = chỉ lịch vận hành (bật / tắt máy, khóa / mở khóa màn hình).
 */
export const actionsFor = (admin: boolean) =>
  (Object.keys(SCHEDULE_ACTIONS) as ScheduleAction[]).filter((a) => (admin ? !isTeachingScheduleAction(a) : !SCHEDULE_ACTIONS[a].adminOnly));

export interface ScheduleTemplate {
  key: string;
  label: string;
  input: Pick<ScheduleInput, 'name' | 'action' | 'daysOfWeek' | 'runDate' | 'runTime'>;
  adminOnly?: boolean;
}

export const SCHEDULE_TEMPLATES: ScheduleTemplate[] = [
  { key: 'wake', label: 'Bật máy 6:45 sáng T2–T6', input: { name: 'Bật máy buổi sáng', action: 'WAKE_ON_LAN', daysOfWeek: [1, 2, 3, 4, 5], runDate: null, runTime: '06:45' } },
  {
    key: 'shutdown',
    label: 'Tắt máy 17:30 T2–T7',
    adminOnly: true,
    input: { name: 'Tắt máy cuối ngày', action: 'SHUTDOWN', daysOfWeek: [1, 2, 3, 4, 5, 6], runDate: null, runTime: '17:30' },
  },
];

const todayIso = (now: Date) => `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;

/** Kiểm tra form (cùng quy tắc Server). Trả về lỗi theo trường. */
export function validateSchedule(f: ScheduleInput, now = new Date()): Partial<Record<'name' | 'days' | 'runDate' | 'runTime' | 'examId' | 'params', string>> {
  const e: Partial<Record<'name' | 'days' | 'runDate' | 'runTime' | 'examId' | 'params', string>> = {};
  const name = f.name.trim();
  if (!name) e.name = 'Nhập tên lịch.';
  else if (name.length > 100) e.name = 'Tên tối đa 100 ký tự.';
  if (!/^\d{2}:\d{2}$/.test(f.runTime)) e.runTime = 'Chọn giờ chạy.';
  if (f.runDate == null) {
    if (!f.daysOfWeek || !f.daysOfWeek.length) e.days = 'Chọn ít nhất một ngày trong tuần.';
  } else if (!/^\d{4}-\d{2}-\d{2}$/.test(f.runDate)) e.runDate = 'Chọn ngày chạy.';
  else if (f.runDate < todayIso(now)) e.runDate = 'Ngày chạy đã qua.';
  if (SCHEDULE_ACTIONS[f.action].needsExam && f.examId == null) e.examId = `Chọn ${getTerms().exam}.`;
  if (f.action === 'START_SESSION' && (f.params?.title ?? '').length > 150) e.params = 'Tiêu đề tối đa 150 ký tự.';
  if (f.action === 'LOCK_SCREEN' && (f.params?.message ?? '').length > 200) e.params = 'Lời nhắn tối đa 200 ký tự.';
  if (f.action === 'FOCUS_ON') {
    const mode = f.params?.mode;
    const n = f.params?.processes?.length ?? 0;
    if (mode !== 'BLACKLIST' && mode !== 'WHITELIST') e.params = 'Chọn chế độ chặn.';
    else if (n === 0) e.params = mode === 'WHITELIST' ? 'Chế độ "Chỉ cho phép" cần ít nhất một ứng dụng.' : 'Thêm ít nhất một ứng dụng cần chặn.';
  }
  return e;
}

/** Chỉ giữ tham số đúng hành động (không gửi rác lên Server). */
export function paramsFor(f: ScheduleInput): ScheduleInput['params'] {
  const p = f.params ?? {};
  switch (f.action) {
    case 'LOCK_SCREEN':
      return p.message?.trim() ? { message: p.message.trim() } : null;
    case 'START_SESSION':
      return p.title?.trim() ? { title: p.title.trim() } : null;
    case 'FOCUS_ON':
      return { mode: p.mode, processes: p.processes ?? [], message: p.message?.trim() || null };
    default:
      return null;
  }
}

/** Kết quả lần chạy do Server ghi ("Đã gửi 4 máy, 9 máy offline ...") → thuật ngữ tiếng Việt thống nhất với giao diện. */
export const fmtScheduleResult = (r: string) => r.replace(/máy offline/g, 'máy ngoại tuyến').replace(/máy online/g, 'máy đang bật');
