import { useCallback } from 'react';
import { create } from 'zustand';
import type { Computer, MetricsEvent, Room, StatusEvent } from '../api/types';
import { onBeforeLogout } from './authStore';

interface ComputerState {
  rooms: Room[];
  /** v1.5: đã nhận GET /rooms ít nhất 1 lần (phân biệt "đang tải" với "không có phòng nào"). */
  roomsLoaded: boolean;
  roomId: number | null;
  computers: Record<number, Computer>;
  /** Thứ tự hiển thị (theo tên máy). */
  order: number[];
  loaded: boolean;
  loadError: string | null;
  setRooms: (rooms: Room[]) => void;
  setRoom: (roomId: number) => void;
  /** v1.5: không còn phòng nào được phép → bỏ chọn phòng, xóa lưới máy. */
  clearRoom: () => void;
  /** `replay`: sự kiện trạng thái nhận được TRONG lúc chờ REST – áp lại lên snapshot (mới hơn snapshot). */
  setComputers: (roomId: number, list: Computer[], replay?: StatusEvent[]) => void;
  setLoadError: (msg: string | null) => void;
}

const byName = (a: Computer, b: Computer) => a.computerName.localeCompare(b.computerName, 'vi', { numeric: true });

export const useComputers = create<ComputerState>((set, get) => ({
  rooms: [],
  roomsLoaded: false,
  roomId: null,
  computers: {},
  order: [],
  loaded: false,
  loadError: null,
  setRooms: (rooms) => set({ rooms, roomsLoaded: true }),
  clearRoom: () => {
    if (get().roomId === null) return;
    pending.length = 0;
    set({ roomId: null, computers: {}, order: [], loaded: false, loadError: null });
  },
  setRoom: (roomId) => {
    if (get().roomId === roomId) return;
    pending.length = 0;
    set({ roomId, computers: {}, order: [], loaded: false, loadError: null });
  },
  setComputers: (roomId, list, replay = []) => {
    if (get().roomId !== roomId) return;
    const computers: Record<number, Computer> = {};
    for (const c of list) computers[c.id] = c;
    let order = [...list].sort(byName).map((c) => c.id);
    for (const e of replay) order = applyStatus(computers, order, e, roomId);
    set({ computers, order, loaded: true, loadError: null });
  },
  setLoadError: (loadError) => set({ loadError }),
}));

// ---- Gom cập nhật realtime theo requestAnimationFrame (50 máy × 0,5 msg/s) ----
type Pending = { kind: 's'; e: StatusEvent } | { kind: 'm'; e: MetricsEvent };
const pending: Pending[] = [];
let rafId = 0;
const statusListeners = new Set<(e: StatusEvent, prev: Computer | undefined) => void>();

export function onStatusChange(cb: (e: StatusEvent, prev: Computer | undefined) => void) {
  statusListeners.add(cb);
  return () => statusListeners.delete(cb);
}

/**
 * Áp 1 sự kiện trạng thái lên bản đồ máy (sửa `computers` tại chỗ), trả về thứ tự mới.
 * Dùng chung cho cập nhật realtime và cho việc áp lại sự kiện đến trong lúc chờ snapshot REST.
 */
export function applyStatus(computers: Record<number, Computer>, order: number[], e: StatusEvent, roomId: number | null): number[] {
  const prev = computers[e.computerId];
  if (!prev) {
    // Máy mới đăng ký lần đầu, đúng phòng đang xem → thêm thẻ (TC01).
    if (e.roomId !== roomId) return order;
    computers[e.computerId] = {
      id: e.computerId,
      computerName: e.computerName,
      ipAddress: e.ipAddress,
      macAddress: '',
      status: e.status,
      specs: null,
      lastHeartbeat: e.timestamp,
      latestMetrics: null,
    };
    return [...order, e.computerId].sort((a, b) => byName(computers[a], computers[b]));
  }
  if (e.roomId != null && e.roomId !== roomId) {
    // Máy vừa được chuyển sang phòng khác (docs/03 Mục 7) → bỏ thẻ khỏi lưới phòng đang xem.
    delete computers[e.computerId];
    return order.filter((id) => id !== e.computerId);
  }
  computers[e.computerId] = {
    ...prev,
    status: e.status,
    // v1.7: khóa có thời hạn – LOCKED mang hạn mới (hoặc không hạn), mở khóa / online xóa hạn, mất kết nối giữ nguyên
    autoUnlockAt: e.status === 'LOCKED' ? (e.autoUnlockAt ?? null) : e.status === 'OFFLINE' ? prev.autoUnlockAt : null,
    // v1.8.4: ý định khóa – sự kiện mang cờ → dùng; LOCKED = đang khóa; ONLINE = đã mở; còn lại (OFFLINE / IN_EXAM) giữ nguyên
    lockRequested: e.lockRequested ?? (e.status === 'LOCKED' ? true : e.status === 'ONLINE' ? false : prev.lockRequested),
    ipAddress: e.ipAddress || prev.ipAddress,
    latestMetrics: e.status === 'OFFLINE' ? null : prev.latestMetrics,
    lastHeartbeat: e.status === 'OFFLINE' ? prev.lastHeartbeat : e.timestamp,
    // v1.12: máy ngoại tuyến không còn ứng dụng đang dùng / thời gian rảnh
    activeApp: e.status === 'OFFLINE' ? null : prev.activeApp,
    openApps: e.status === 'OFFLINE' ? null : prev.openApps,
    idleSeconds: e.status === 'OFFLINE' ? null : prev.idleSeconds,
  };
  return order;
}

// Ghi lại sự kiện trạng thái trong lúc đang chờ snapshot REST (xem useRoomFeed).
const recorders = new Set<StatusEvent[]>();
/** Bắt đầu ghi; gọi hàm trả về để dừng và lấy danh sách sự kiện đã nhận. */
export function recordStatusEvents(): () => StatusEvent[] {
  const buf: StatusEvent[] = [];
  recorders.add(buf);
  return () => {
    recorders.delete(buf);
    return buf;
  };
}

/**
 * Áp 1 sự kiện /topic/computers/metrics lên thẻ máy (hàm thuần).
 * v1.12: `activeApp` / `idleSeconds` – Server cũ không gửi trường → giữ giá trị trước.
 */
export function mergeMetrics(c: Computer, e: MetricsEvent, now = Date.now()): Computer {
  return {
    ...c,
    latestMetrics: { cpuPercent: e.cpuPercent, ramPercent: e.ramPercent, diskPercent: e.diskPercent },
    lastHeartbeat: e.timestamp,
    // v1.7: chỉ có khi máy đang nhận trình chiếu; không có → bỏ số đo cũ
    broadcastRx: e.broadcast ? { ...e.broadcast, at: now } : null,
    activeApp: e.activeApp !== undefined ? e.activeApp : c.activeApp,
    openApps: e.openApps !== undefined ? e.openApps : c.openApps, // v1.22
    idleSeconds: e.idleSeconds !== undefined ? e.idleSeconds : c.idleSeconds,
  };
}

function flush() {
  rafId = 0;
  if (!pending.length) return;
  const st = useComputers.getState();
  const computers = { ...st.computers };
  let order = st.order;
  const notify: [StatusEvent, Computer | undefined][] = [];
  for (const p of pending.splice(0)) {
    if (p.kind === 'm') {
      const c = computers[p.e.computerId];
      if (!c) continue;
      computers[c.id] = mergeMetrics(c, p.e);
    } else {
      const prev = computers[p.e.computerId];
      if (!prev && p.e.roomId !== st.roomId) continue;
      order = applyStatus(computers, order, p.e, st.roomId);
      notify.push([p.e, prev]);
    }
  }
  useComputers.setState({ computers, order });
  for (const [e, prev] of notify) for (const l of statusListeners) l(e, prev);
}

export function queueStatus(e: StatusEvent) {
  for (const r of recorders) r.push(e);
  pending.push({ kind: 's', e });
  if (!rafId) rafId = requestAnimationFrame(flush);
}
export function queueMetrics(e: MetricsEvent) {
  pending.push({ kind: 'm', e });
  if (!rafId) rafId = requestAnimationFrame(flush);
}

// Đăng xuất → người đăng nhập sau (có thể là tài khoản khác) không thấy danh sách phòng / máy của phiên trước.
onBeforeLogout(() => {
  pending.length = 0;
  useComputers.setState({ rooms: [], roomsLoaded: false, roomId: null, computers: {}, order: [], loaded: false, loadError: null });
});

/** roomId → tên phòng (dùng để hiển thị chi tiết nhật ký dạng "roomId=1"). */
export function useRoomNameOf(): (roomId: number) => string | undefined {
  const rooms = useComputers((s) => s.rooms);
  return useCallback((id: number) => rooms.find((r) => r.id === id)?.roomName, [rooms]);
}

/**
 * v1.7: lệnh khởi động lại / tắt máy đang đếm ngược (sự kiện POWER_SCHEDULED / POWER_CANCELLED trên
 * /topic/computers/events) → cập nhật thẻ máy. Máy không có trong phòng đang xem → bỏ qua.
 */
export function applyPowerEvent(computerId: number, pending: Computer['pendingPower']) {
  const st = useComputers.getState();
  const prev = st.computers[computerId];
  if (!prev) return;
  useComputers.setState({ computers: { ...st.computers, [computerId]: { ...prev, pendingPower: pending } } });
}
