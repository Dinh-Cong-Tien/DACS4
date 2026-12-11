import type { AlertMetric, CommandResult, ComputerStatus, ExamStatus, PowerAction } from '../api/types';

export const STATUS_LABEL: Record<ComputerStatus, string> = {
  ONLINE: 'Trực tuyến',
  OFFLINE: 'Ngoại tuyến',
  LOCKED: 'Đang khóa',
  IN_EXAM: 'Đang thi',
};

export const STATUS_COLOR: Record<ComputerStatus, string> = {
  ONLINE: '#16a34a',
  OFFLINE: '#94a3b8',
  LOCKED: '#d97706',
  IN_EXAM: '#7c3aed',
};

export const EXAM_STATUS_LABEL: Record<ExamStatus, string> = {
  DRAFT: 'Nháp',
  ACTIVE: 'Đang thi',
  ENDING: 'Đang thu bài',
  FINISHED: 'Đã kết thúc',
};

export const POWER_LABEL: Record<PowerAction, string> = {
  REBOOT: 'Khởi động lại',
  SHUTDOWN: 'Tắt máy',
  LOGOFF: 'Đăng xuất',
};

export const METRIC_LABEL: Record<AlertMetric, string> = { CPU: 'CPU', RAM: 'RAM', DISK: 'Ổ đĩa' };

export const VIOLATION_LABEL: Record<string, string> = {
  VM_DETECTED: 'Chạy trong máy ảo',
  MULTI_MONITOR: 'Nhiều màn hình',
  FOCUS_LOST: 'Rời khỏi bài thi',
  AGENT_DISCONNECTED: 'Mất kết nối',
  TOOL_BLOCKED: 'Mở công cụ bị cấm',
  USB_DEVICE: 'Cắm thiết bị USB',
};

/** Server trả thời gian ISO không múi giờ (giờ Server) → hiểu là giờ địa phương. */
export function parseTime(iso: string | null | undefined): number | null {
  if (!iso) return null;
  const t = Date.parse(iso);
  return Number.isNaN(t) ? null : t;
}

const pad = (n: number) => String(n).padStart(2, '0');

export function formatTime(iso: string | null | undefined): string {
  const t = parseTime(iso);
  if (t == null) return '—';
  const d = new Date(t);
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function formatDateTime(iso: string | null | undefined): string {
  const t = parseTime(iso);
  if (t == null) return '—';
  const d = new Date(t);
  return `${pad(d.getDate())}/${pad(d.getMonth() + 1)} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/** "vừa xong", "5 phút trước", "2 giờ trước", "3 ngày trước". */
export function timeAgo(iso: string | null | undefined, now = Date.now()): string {
  const t = parseTime(iso);
  if (t == null) return '—';
  const s = Math.max(0, Math.round((now - t) / 1000));
  if (s < 45) return 'vừa xong';
  const m = Math.round(s / 60);
  if (m < 60) return `${m} phút trước`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h} giờ trước`;
  return `${Math.round(h / 24)} ngày trước`;
}

/** Đếm ngược mm:ss (âm → 00:00). */
export function countdown(targetIso: string | null | undefined, now = Date.now()): string {
  const t = parseTime(targetIso);
  if (t == null) return '—';
  const s = Math.max(0, Math.ceil((t - now) / 1000));
  return `${pad(Math.floor(s / 60))}:${pad(s % 60)}`;
}

export function formatIdle(sec: number | null | undefined): string | null {
  if (sec == null || sec < 60) return null;
  const m = Math.floor(sec / 60);
  return m < 60 ? `Không thao tác ${m} phút` : `Không thao tác ${Math.floor(m / 60)} giờ ${m % 60} phút`;
}

export function pct(v: number | null | undefined): string {
  return v == null || Number.isNaN(v) ? '—' : `${Math.round(v)}%`;
}

export function formatBytes(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(0)} KB`;
  return `${(n / 1024 / 1024).toFixed(1)} MB`;
}

/** Tóm tắt kết quả lệnh bằng tiếng Việt: "Đã gửi 3 máy · 1 máy ngoại tuyến · 1 máy đang thi". */
export function summarizeResult(r: Pick<CommandResult, 'dispatched' | 'skippedOffline' | 'skippedInExam' | 'skippedOnline'>, wol = false): string {
  const parts: string[] = [];
  parts.push(wol ? `Đã gửi tín hiệu bật tới ${r.dispatched.length} máy` : `Đã gửi tới ${r.dispatched.length} máy`);
  if (r.skippedOffline.length) parts.push(`${r.skippedOffline.length} máy ngoại tuyến`);
  if (r.skippedInExam.length) parts.push(`${r.skippedInExam.length} máy đang thi (bỏ qua)`);
  if (r.skippedOnline?.length) parts.push(`${r.skippedOnline.length} máy đang bật sẵn`);
  return parts.join(' · ');
}

/** Điểm số hiển thị 1 chữ số thập phân, bỏ ".0". */
export function formatScore(v: number | null | undefined): string {
  if (v == null) return '—';
  const r = Math.round(v * 10) / 10;
  return Number.isInteger(r) ? String(r) : r.toFixed(1).replace('.', ',');
}
