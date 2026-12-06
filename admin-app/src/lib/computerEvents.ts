// v1.7 – sự kiện riêng từng máy trên /topic/computers/events (docs/03 Mục 6). Server gắn header phòng nên giảng viên
// chỉ nhận sự kiện của phòng được phân công. Hàm ở đây thuần (test được); AppShell đăng ký nhận và hiện thông báo.

export type FailSafeState = 'EXAM' | 'LOCKED' | 'BROADCAST';

interface EventBase {
  computerId: number;
  roomId: number | null;
  computerName: string;
  timestamp: string;
}

/** Agent tự mở khóa vì ≥ 15 s không nghe thấy Server (docs/07 §1c); báo lại khi kết nối lại. */
export interface FailSafeEvent extends EventBase {
  type: 'FAILSAFE';
  silenceSeconds: number;
  states: FailSafeState[];
  count: number;
  at: string | null;
  /** Máy còn lệnh khóa → Server đã khóa lại ngay khi kết nối. */
  relocked: boolean;
}

/** Sinh viên bấm "Đã hiểu" trên tin nhắn (v1.7). */
export interface MessageReadEvent extends EventBase {
  type: 'MESSAGE_READ';
  messageId: string;
  readAt: string;
}

/** Lệnh khởi động lại / tắt máy có hẹn giờ đã được gửi hoặc đã hủy (v1.7). */
export interface PowerEvent extends EventBase {
  type: 'POWER_SCHEDULED' | 'POWER_CANCELLED';
  action: 'REBOOT' | 'SHUTDOWN';
  /** Thời điểm máy sẽ tắt / khởi động lại (POWER_SCHEDULED). */
  executeAt?: string | null;
  delaySeconds?: number;
}

/** v1.12 (docs/03 Mục 17.3): cắm / rút thiết bị USB. */
export interface UsbEvent extends Omit<EventBase, 'timestamp'> {
  type: 'USB';
  action: 'INSERT' | 'REMOVE';
  deviceClass: string;
  name: string | null;
  severity: 'INFO' | 'WARN' | 'CRIT';
  at: string;
  timestamp?: string;
}

export type ComputerEvent = FailSafeEvent | MessageReadEvent | PowerEvent | UsbEvent;

const STATE_TEXT: Record<FailSafeState, string> = {
  EXAM: 'đang thi',
  LOCKED: 'đang bị khóa',
  BROADCAST: 'đang xem trình chiếu',
};

/** "đang bị khóa và đang xem trình chiếu" (giữ thứ tự Server gửi, bỏ giá trị lạ). */
export function describeStates(states: readonly string[]): string {
  const parts = states.filter((s): s is FailSafeState => s in STATE_TEXT).map((s) => STATE_TEXT[s]);
  return parts.length ? parts.join(' và ') : 'đang bị điều khiển';
}

/** Nội dung thông báo cho giảng viên khi một máy báo Fail-safe. */
export function failSafeNotice(e: FailSafeEvent): { title: string; body: string } {
  const secs = Math.max(15, Math.round(e.silenceSeconds));
  const times = e.count > 1 ? ` (${e.count} lần)` : '';
  const after = e.relocked
    ? 'Máy đã được khóa lại tự động khi kết nối lại.'
    : e.states.includes('EXAM')
      ? 'Máy đã vào lại bài thi với thời gian còn lại; bài làm vẫn được giữ.'
      : 'Kiểm tra lại máy nếu cần.';
  return {
    title: `${e.computerName} đã tự mở khóa${times}`,
    body: `Mất kết nối máy chủ ${secs} giây khi ${describeStates(e.states)} nên Fail-safe trả lại quyền sử dụng. ${after}`,
  };
}

// ---- Phân phối trong app: AppShell nhận STOMP 1 lần rồi chuyển cho các màn hình đang quan tâm ----
type Listener = (e: ComputerEvent) => void;
const listeners = new Set<Listener>();

/** Đăng ký nhận sự kiện máy (trả hàm hủy). */
export function onComputerEvent(fn: Listener): () => void {
  listeners.add(fn);
  return () => void listeners.delete(fn);
}

export function emitComputerEvent(e: ComputerEvent): void {
  for (const fn of [...listeners]) {
    try {
      fn(e);
    } catch {
      /* một màn hình lỗi không chặn màn hình khác */
    }
  }
}
