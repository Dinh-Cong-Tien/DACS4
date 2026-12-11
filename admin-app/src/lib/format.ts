import type { ComputerStatus, ExamStatus, ViolationType } from '../api/types';
import { getTerms } from '../store/termsStore';

const pad = (n: number) => String(n).padStart(2, '0');

export function fmtTime(iso: string | null | undefined): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}

export function fmtDateTime(iso: string | null | undefined): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return `${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function fmtCountdown(totalSeconds: number): string {
  const s = Math.max(0, Math.floor(totalSeconds));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  return h > 0 ? `${h}:${pad(m)}:${pad(sec)}` : `${pad(m)}:${pad(sec)}`;
}

export function fmtAgo(iso: string | null | undefined, now = Date.now()): string {
  if (!iso) return 'chưa từng kết nối';
  const diff = Math.max(0, Math.round((now - new Date(iso).getTime()) / 1000));
  if (diff < 60) return `${diff} giây trước`;
  if (diff < 3600) return `${Math.floor(diff / 60)} phút trước`;
  if (diff < 86400) return `${Math.floor(diff / 3600)} giờ trước`;
  return fmtDateTime(iso);
}

/** ISO-8601 không kèm múi giờ, đúng định dạng Server trả (2026-11-20T09:30:00). */
export function isoNow(d = new Date()): string {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}

export const STATUS_LABEL: Record<ComputerStatus, string> = {
  ONLINE: 'Trực tuyến',
  OFFLINE: 'Ngoại tuyến',
  LOCKED: 'Đang khóa',
  IN_EXAM: 'Đang thi',
};

export const EXAM_STATUS_LABEL: Record<ExamStatus, string> = {
  DRAFT: 'Chưa bắt đầu',
  ACTIVE: 'Đang diễn ra',
  ENDING: 'Đang thu bài',
  FINISHED: 'Đã kết thúc',
};

export const VIOLATION_LABEL: Record<ViolationType, string> = {
  VM_DETECTED: 'Chạy trên máy ảo',
  MULTI_MONITOR: 'Cắm thêm màn hình',
  FOCUS_LOST: 'Rời cửa sổ thi',
  AGENT_DISCONNECTED: 'Mất kết nối giữa giờ',
  TOOL_BLOCKED: 'Dùng công cụ trái phép',
  USB_DEVICE: 'Cắm thiết bị USB',
};

export const AUDIT_ACTION_LABEL: Record<string, string> = {
  LOGIN: 'Đăng nhập',
  LOCK_SCREEN: 'Khóa màn hình',
  UNLOCK_SCREEN: 'Mở khóa',
  REBOOT: 'Khởi động lại',
  SHUTDOWN: 'Tắt máy',
  KILL_PROCESS: 'Tắt tiến trình',
  REMOTE_START: 'Bắt đầu điều khiển',
  REMOTE_STOP: 'Dừng điều khiển',
  BROADCAST_START: 'Bắt đầu trình chiếu',
  BROADCAST_STOP: 'Dừng trình chiếu',
  get CREATE_EXAM() {
    return `Tạo ${getTerms().exam}`;
  },
  get START_EXAM() {
    return `Bắt đầu ${getTerms().exam}`;
  },
  get END_EXAM() {
    return `Kết thúc ${getTerms().exam}`;
  },
  CREATE_USER: 'Tạo tài khoản',
  UPDATE_USER: 'Sửa tài khoản',
  DELETE_USER: 'Xóa tài khoản',
  CREATE_ROOM: 'Tạo phòng máy',
  UPDATE_ROOM: 'Sửa phòng máy',
  DELETE_ROOM: 'Xóa phòng máy',
  MOVE_COMPUTER: 'Chuyển phòng',
  DELETE_COMPUTER: 'Xóa máy trạm',
  SEND_MESSAGE: 'Gửi tin nhắn',
  WAKE_ON_LAN: 'Bật máy (Wake-on-LAN)',
  CHANGE_PASSWORD: 'Đổi mật khẩu',
  UPDATE_ALERT_RULE: 'Sửa ngưỡng cảnh báo',
  // v1.6
  UPDATE_LAYOUT: 'Sửa sơ đồ phòng',
  CREATE_SCHEDULE: 'Tạo lịch hẹn giờ',
  UPDATE_SCHEDULE: 'Sửa lịch hẹn giờ',
  DELETE_SCHEDULE: 'Xóa lịch hẹn giờ',
  SCHEDULE_RUN: 'Chạy lịch hẹn giờ',
  get SESSION_START() {
    return `Bắt đầu ${getTerms().session}`;
  },
  get SESSION_END() {
    return `Kết thúc ${getTerms().session}`;
  },
  APP_POLICY: 'Kiểm soát ứng dụng',
  // v1.7
  FAILSAFE_UNLOCK: 'Fail-safe tự mở khóa',
  CANCEL_POWER: 'Hủy lệnh tắt / khởi động lại / đăng xuất',
  // v1.19
  LOGOFF: 'Đăng xuất Windows',
  LAUNCH: 'Chạy chương trình / mở web',
  SEND_FILE: 'Gửi file',
  EDIT_ATTENDANCE: 'Sửa điểm danh',
  // v1.8 – danh sách lớp, mã phòng, phòng chờ
  CLASS_CREATE: 'Tạo lớp',
  CLASS_UPDATE: 'Đổi tên lớp',
  CLASS_DELETE: 'Xóa lớp',
  CLASS_CODE_ROTATE: 'Đổi mã kích hoạt lớp',
  CLASS_IMPORT: 'Nhập danh sách lớp',
  STUDENT_RESET_PIN: 'Đặt lại PIN',
  ROOM_CODE_ROTATE: 'Đổi mã phòng',
  get PARTICIPANT_ADMIT() {
    return `Cho vào ${getTerms().session}`;
  },
  get PARTICIPANT_REJECT() {
    return `Từ chối vào ${getTerms().session}`;
  },
  get STUDENT_ACTIVATE() {
    return `Kích hoạt tài khoản ${getTerms().user}`;
  },
  // v1.10 – bài tập thực hành
  WORKSPACE_CREATE: 'Tạo bài tập',
  WORKSPACE_START: 'Phát đề bài tập',
  WORKSPACE_EXTEND: 'Gia hạn bài tập',
  WORKSPACE_COLLECT: 'Thu bài tập',
  WORKSPACE_CLOSE: 'Kết thúc bài tập',
  WORKSPACE_DELETE: 'Xóa bài tập',
  // v1.13 – chuyên cần lớp, ngoại lệ kiểm soát ứng dụng
  EDIT_ROSTER_ATTENDANCE: 'Sửa chuyên cần lớp',
  APP_POLICY_EXCEPTIONS: 'Ngoại lệ kiểm soát ứng dụng',
};

/** Tông màu nhãn thao tác (nhật ký, lịch sử lệnh). */
export const AUDIT_ACTION_TONE: Record<string, 'ok' | 'warn' | 'crit' | 'info' | 'accent' | 'muted'> = {
  REBOOT: 'crit',
  SHUTDOWN: 'crit',
  KILL_PROCESS: 'crit',
  DELETE_USER: 'crit',
  DELETE_ROOM: 'crit',
  DELETE_COMPUTER: 'crit',
  LOCK_SCREEN: 'warn',
  UNLOCK_SCREEN: 'ok',
  WAKE_ON_LAN: 'ok',
  START_EXAM: 'info',
  END_EXAM: 'info',
  CREATE_EXAM: 'info',
  SEND_MESSAGE: 'info',
  BROADCAST_START: 'accent',
  BROADCAST_STOP: 'accent',
  REMOTE_START: 'accent',
  REMOTE_STOP: 'accent',
  SESSION_START: 'accent',
  SESSION_END: 'accent',
  APP_POLICY: 'warn',
  SCHEDULE_RUN: 'info',
  FAILSAFE_UNLOCK: 'warn',
  CANCEL_POWER: 'ok',
  LOGOFF: 'crit',
  LAUNCH: 'accent',
  SEND_FILE: 'info',
  EDIT_ATTENDANCE: 'info',
  CLASS_CREATE: 'info',
  CLASS_UPDATE: 'info',
  CLASS_DELETE: 'crit',
  CLASS_CODE_ROTATE: 'warn',
  CLASS_IMPORT: 'info',
  STUDENT_RESET_PIN: 'warn',
  ROOM_CODE_ROTATE: 'accent',
  PARTICIPANT_ADMIT: 'ok',
  PARTICIPANT_REJECT: 'warn',
  STUDENT_ACTIVATE: 'ok',
  WORKSPACE_CREATE: 'info',
  WORKSPACE_START: 'info',
  WORKSPACE_EXTEND: 'info',
  WORKSPACE_COLLECT: 'info',
  WORKSPACE_CLOSE: 'info',
  WORKSPACE_DELETE: 'crit',
  EDIT_ROSTER_ATTENDANCE: 'info',
  APP_POLICY_EXCEPTIONS: 'warn',
};

/** Các thao tác được coi là "lệnh" trong trang Lịch sử lệnh (docs/03 v1.3). */
export const COMMAND_ACTIONS = [
  'LOCK_SCREEN',
  'UNLOCK_SCREEN',
  'REBOOT',
  'SHUTDOWN',
  'SEND_MESSAGE',
  'WAKE_ON_LAN',
  'KILL_PROCESS',
  'REMOTE_START',
  'REMOTE_STOP',
  'BROADCAST_START',
  'BROADCAST_STOP',
  'START_EXAM',
  'END_EXAM',
  'CANCEL_POWER',
  'FAILSAFE_UNLOCK',
  'LOGOFF',
  'LAUNCH',
  'SEND_FILE',
] as const;

/**
 * v1.19: chữ cho lệnh nguồn đang đếm ngược. `short` cho chip thẻ máy ("Tắt 09:31"), `verb` trong câu
 * ("sẽ đăng xuất lúc…"), `noun` cho nút hủy ("Hủy lệnh đăng xuất").
 */
export function powerText(action: string | null | undefined): { short: string; verb: string; noun: string } {
  if (action === 'REBOOT') return { short: 'Khởi động lại', verb: 'khởi động lại', noun: 'khởi động lại' };
  if (action === 'LOGOFF') return { short: 'Đăng xuất', verb: 'đăng xuất', noun: 'đăng xuất' };
  return { short: 'Tắt', verb: 'tắt', noun: 'tắt máy' };
}

export const METRIC_LABEL: Record<'CPU' | 'RAM' | 'DISK', string> = { CPU: 'CPU', RAM: 'RAM', DISK: 'Ổ đĩa' };

/** "90 giây" / "5 phút" / "1 giờ 30 phút" – thời lượng ngắn gọn. */
export function fmtDuration(totalSeconds: number): string {
  const s = Math.max(0, Math.round(totalSeconds));
  if (s < 60) return `${s} giây`;
  if (s < 3600) return s % 60 ? `${Math.floor(s / 60)} phút ${s % 60} giây` : `${s / 60} phút`;
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  return m ? `${h} giờ ${m} phút` : `${h} giờ`;
}

/** Dung lượng GB gọn: 16 → "16 GB", 7.8 → "7,8 GB"; thiếu → "—". */
export function fmtGb(v: number | null | undefined): string {
  if (typeof v !== 'number' || !Number.isFinite(v)) return '—';
  return `${(Number.isInteger(v) ? v : Math.round(v * 10) / 10).toLocaleString('vi-VN')} GB`;
}

/** Tóm tắt cấu hình 1 dòng ("i5-12400 · 16 GB · Windows 11 Pro"); `specs` là JSON tự do của Agent nên bỏ qua trường thiếu. */
export function specsSummary(s: { os?: string; cpu?: string; ramGb?: number } | null | undefined): string | null {
  if (!s) return null;
  const parts = [s.cpu, typeof s.ramGb === 'number' ? fmtGb(s.ramGb) : null, s.os].filter((x): x is string => !!x);
  return parts.length ? parts.join(' · ') : null;
}
