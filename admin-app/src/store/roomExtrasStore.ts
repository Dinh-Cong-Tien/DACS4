// Dữ liệu theo phòng đang xem của v1.6: chế độ tập trung (F5 – chính sách + ứng dụng bị chặn) và buổi học (F4).
// Gắn 1 lần trong AppShell (`useRoomExtras`) để badge trên thẻ máy / sơ đồ và banner buổi học sống ở mọi trang.
// Đổi phòng / mất quyền phòng (403 ROOM_FORBIDDEN, accessSync) → xóa sạch, không giữ dữ liệu phòng cũ.
import { useEffect } from 'react';
import { create } from 'zustand';
import { api } from '../api/endpoints';
import { realtime } from '../api/realtime';
import type { AppBlockEvent, AppPolicy, ClassSession, SessionEvent } from '../api/types';
import { onAccessChanged, onRoomForbidden } from '../lib/roomAccess';
import { onBeforeLogout } from './authStore';

const BLOCKS_MAX = 200;

interface RoomExtras {
  roomId: number | null;
  /** null = chưa tải / Server chưa hỗ trợ. */
  policy: AppPolicy | null;
  blocks: AppBlockEvent[];
  /** computerId → thời điểm (ms) bị chặn ứng dụng gần nhất. */
  lastBlockAt: Record<number, number>;
  /** Buổi học đang mở (null = không có). */
  session: ClassSession | null;
  presentCount: number;
  /** Tổng số máy của phòng theo Server (null = dùng số máy trong lưới). */
  totalComputers: number | null;
  /** Đã nhận trạng thái buổi học ít nhất 1 lần (tránh nháy nút "Bắt đầu buổi học" khi đang tải). */
  sessionLoaded: boolean;
  /** Server chưa có API v1.6 (404/405) → ẩn các phần liên quan thay vì báo lỗi. */
  sessionUnsupported: boolean;
}

const EMPTY: Omit<RoomExtras, 'roomId'> = {
  policy: null,
  blocks: [],
  lastBlockAt: {},
  session: null,
  presentCount: 0,
  totalComputers: null,
  sessionLoaded: false,
  sessionUnsupported: false,
};

export const useRoomExtras = create<RoomExtras>(() => ({ roomId: null, ...EMPTY }));
const set = useRoomExtras.setState;
const get = useRoomExtras.getState;

const blockTime = (b: AppBlockEvent, now = Date.now()) => {
  const t = Date.parse(b.createdAt);
  return Number.isFinite(t) ? Math.min(t, now) : now;
};

/** Gộp sự kiện chặn ứng dụng (khử trùng theo id, mới nhất trước) – hàm thuần. */
export function mergeBlocks(list: AppBlockEvent[], add: AppBlockEvent[], max = BLOCKS_MAX): AppBlockEvent[] {
  const seen = new Set(list.map((b) => b.id));
  const fresh = add.filter((b) => !seen.has(b.id));
  if (!fresh.length) return list;
  return [...fresh, ...list].sort((a, b) => blockTime(b) - blockTime(a) || b.id - a.id).slice(0, max);
}

export function lastBlockMap(list: AppBlockEvent[]): Record<number, number> {
  const m: Record<number, number> = {};
  for (const b of list) {
    const t = blockTime(b);
    if (!m[b.computerId] || m[b.computerId] < t) m[b.computerId] = t;
  }
  return m;
}

function pushBlocks(roomId: number, add: AppBlockEvent[]) {
  if (get().roomId !== roomId) return;
  const blocks = mergeBlocks(get().blocks, add.filter((b) => b.roomId == null || b.roomId === roomId));
  if (blocks !== get().blocks) set({ blocks, lastBlockAt: lastBlockMap(blocks) });
}

export function setPolicy(roomId: number, p: AppPolicy) {
  if (get().roomId === roomId) set({ policy: { ...p, processes: p.processes ?? [] } });
}

export function applySessionEvent(roomId: number, e: SessionEvent) {
  if (get().roomId !== roomId) return;
  set({
    session: e.active ? e.session : null,
    presentCount: e.presentCount ?? e.session?.presentCount ?? 0,
    totalComputers: e.totalComputers ?? e.session?.totalComputers ?? null,
    sessionLoaded: true,
  });
}

const unsupported = (e: unknown) => {
  const s = (e as { response?: { status?: number } })?.response?.status;
  return s === 404 || s === 405;
};

/** Gắn trong AppShell. */
export function useRoomExtrasFeed(roomId: number | null) {
  useEffect(() => {
    set({ roomId, ...EMPTY });
    if (roomId == null) return;
    let disposed = false;

    const loadPolicy = () =>
      api
        .appPolicy(roomId)
        .then((p) => !disposed && setPolicy(roomId, p))
        .catch(() => {});
    const loadBlocks = () =>
      api
        .appBlocks(roomId, 100)
        .then((l) => !disposed && pushBlocks(roomId, l))
        .catch(() => {});
    const loadSession = () =>
      api
        .activeSession(roomId)
        .then((s) => {
          if (disposed || get().roomId !== roomId) return;
          set({ session: s, presentCount: s?.presentCount ?? 0, totalComputers: s?.totalComputers ?? null, sessionLoaded: true });
        })
        .catch((e) => {
          if (!disposed && unsupported(e)) set({ sessionUnsupported: true, sessionLoaded: true });
        });
    const loadAll = () => {
      void loadPolicy();
      void loadBlocks();
      void loadSession();
    };

    const subs = [
      realtime.subscribe(`/topic/rooms/${roomId}/app-policy`, (p: AppPolicy) => setPolicy(roomId, p)),
      realtime.subscribe(`/topic/rooms/${roomId}/session`, (e: SessionEvent) => applySessionEvent(roomId, e)),
      // Topic toàn cục (Server lọc theo phòng được phân công) → lọc phòng đang xem.
      realtime.subscribe('/topic/app-blocks', (b: AppBlockEvent) => {
        if (b.roomId === roomId) pushBlocks(roomId, [b]);
      }),
    ];
    const offConn = realtime.onConnected(loadAll);
    if (!realtime.isConnected) loadAll();

    const clear = () => {
      if (get().roomId === roomId) set({ ...EMPTY });
    };
    // Mất quyền phòng → bỏ dữ liệu ngay; accessSync sẽ chuyển sang phòng khác (effect chạy lại).
    const offForbidden = onRoomForbidden((ctx) => ctx.roomId === roomId && clear());
    const offAccess = onAccessChanged((allowed) => allowed && !allowed.has(roomId) && clear());

    return () => {
      disposed = true;
      subs.forEach((u) => u());
      offConn();
      offForbidden();
      offAccess();
    };
  }, [roomId]);
}

onBeforeLogout(() => set({ roomId: null, ...EMPTY }));
