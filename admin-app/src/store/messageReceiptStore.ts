import { create } from 'zustand';
import { onBeforeLogout } from './authStore';

// v1.7 – "đã xem" tin nhắn: sau khi gửi SEND_MESSAGE, Server trả messageId; sinh viên bấm "Đã hiểu" → MESSAGE_READ trên
// /topic/computers/events. Giữ tin gần nhất (đủ cho thao tác lớp học, không phình bộ nhớ) để hiện bảng theo dõi.

export type MessageLevel = 'INFO' | 'WARNING' | 'URGENT';

export interface TrackedMessage {
  id: string;
  text: string;
  level: MessageLevel;
  sentAt: number;
  /** Máy đã nhận tin (dispatched) → tên máy. */
  recipients: Record<number, string>;
  /** computerId → thời điểm xác nhận (epoch ms). */
  read: Record<number, number>;
}

interface ReceiptState {
  current: TrackedMessage | null;
  /** Bảng theo dõi đang mở (người dùng có thể thu nhỏ / đóng). */
  open: boolean;
}

export const useMessageReceipts = create<ReceiptState>(() => ({ current: null, open: false }));

/** Bắt đầu theo dõi tin vừa gửi (thay tin cũ). */
export function trackMessage(id: string, text: string, level: MessageLevel, recipients: Record<number, string>, now = Date.now()) {
  useMessageReceipts.setState({ current: { id, text, level, sentAt: now, recipients, read: {} }, open: true });
}

/** Áp 1 sự kiện MESSAGE_READ – hàm thuần: trả tin mới (hoặc chính `m` nếu không liên quan / trùng). */
export function applyRead(m: TrackedMessage | null, messageId: string, computerId: number, at: number): TrackedMessage | null {
  if (!m || m.id !== messageId || !(computerId in m.recipients) || computerId in m.read) return m;
  return { ...m, read: { ...m.read, [computerId]: at } };
}

export function markRead(messageId: string, computerId: number, at = Date.now()) {
  const st = useMessageReceipts.getState();
  const next = applyRead(st.current, messageId, computerId, at);
  if (next !== st.current) useMessageReceipts.setState({ current: next });
}

/** Đếm & danh sách máy chưa xem (sắp theo tên) – hàm thuần. */
export function receiptSummary(m: TrackedMessage): { read: number; total: number; unread: string[] } {
  const ids = Object.keys(m.recipients).map(Number);
  const unread = ids.filter((id) => !(id in m.read)).map((id) => m.recipients[id]);
  unread.sort((a, b) => a.localeCompare(b, 'vi', { numeric: true }));
  return { read: ids.length - unread.length, total: ids.length, unread };
}

export const closeReceipts = () => useMessageReceipts.setState({ open: false });
export const reopenReceipts = () => useMessageReceipts.setState((s) => ({ open: !!s.current }));

// v1.19: đăng xuất → bỏ bảng "đã xem" của phiên trước (tài khoản đăng nhập sau không thấy tin / tên máy của người khác).
onBeforeLogout(() => useMessageReceipts.setState({ current: null, open: false }));
