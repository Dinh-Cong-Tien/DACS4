import { create } from 'zustand';
import { onBeforeLogout } from './authStore';

// v1.7 – theo dõi Wake-on-LAN: gói magic là UDP không có xác nhận, nên sau khi gửi Admin App tự theo dõi máy nào
// thật sự trực tuyến trở lại (sự kiện /topic/computers/status) trong WAKE_WATCH_MS, rồi báo máy nào chưa lên.

/** Máy tính thường mất 30–120 s để khởi động + Agent kết nối; chờ tối đa 4 phút. */
export const WAKE_WATCH_MS = 4 * 60_000;

export interface WakeWatch {
  startedAt: number;
  /** computerId → tên máy (các máy đã được gửi gói). */
  targets: Record<number, string>;
  /** computerId → thời điểm trực tuyến lại. */
  online: Record<number, number>;
}

interface WakeState {
  watch: WakeWatch | null;
  open: boolean;
  now: number;
}

export const useWakeTracker = create<WakeState>(() => ({ watch: null, open: false, now: Date.now() }));

let timer: ReturnType<typeof setInterval> | undefined;

export function startWakeWatch(targets: Record<number, string>, now = Date.now()) {
  if (!Object.keys(targets).length) return;
  useWakeTracker.setState({ watch: { startedAt: now, targets, online: {} }, open: true, now });
  clearInterval(timer);
  timer = setInterval(() => {
    const st = useWakeTracker.getState();
    const t = Date.now();
    useWakeTracker.setState({ now: t });
    if (!st.watch || wakeSummary(st.watch, t).finished) clearInterval(timer);
  }, 1000);
}

/** Áp 1 sự kiện trạng thái – hàm thuần: máy đang theo dõi chuyển khác OFFLINE trong thời gian chờ → đã bật. */
export function applyWakeStatus(w: WakeWatch | null, computerId: number, status: string, at: number): WakeWatch | null {
  if (!w || !(computerId in w.targets) || computerId in w.online || status === 'OFFLINE') return w;
  if (at - w.startedAt > WAKE_WATCH_MS) return w;
  return { ...w, online: { ...w.online, [computerId]: at } };
}

export function onWakeStatus(computerId: number, status: string, at = Date.now()) {
  const st = useWakeTracker.getState();
  const next = applyWakeStatus(st.watch, computerId, status, at);
  if (next !== st.watch) useWakeTracker.setState({ watch: next });
}

/** Tổng hợp – hàm thuần. finished = mọi máy đã lên hoặc hết thời gian chờ. */
export function wakeSummary(w: WakeWatch, now: number) {
  const ids = Object.keys(w.targets).map(Number);
  const pending = ids.filter((id) => !(id in w.online)).map((id) => w.targets[id]);
  pending.sort((a, b) => a.localeCompare(b, 'vi', { numeric: true }));
  const elapsed = Math.max(0, now - w.startedAt);
  const finished = pending.length === 0 || elapsed >= WAKE_WATCH_MS;
  return { up: ids.length - pending.length, total: ids.length, pending, elapsedSec: Math.floor(elapsed / 1000), finished };
}

export const closeWakeTracker = () => {
  clearInterval(timer);
  useWakeTracker.setState({ open: false });
};

// v1.19: đăng xuất → dừng theo dõi bật máy của phiên trước (bộ đếm 1 s cũng dừng), người đăng nhập sau không thấy bảng cũ.
onBeforeLogout(() => {
  clearInterval(timer);
  useWakeTracker.setState({ watch: null, open: false });
});
