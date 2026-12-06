// Dữ liệu theo phòng đang xem của v1.6: chế độ tập trung (F5 – chính sách + ứng dụng bị chặn) và buổi học (F4).
// Gắn 1 lần trong AppShell (`useRoomExtras`) để badge trên thẻ máy / sơ đồ và banner buổi học sống ở mọi trang.
// Đổi phòng / mất quyền phòng (403 ROOM_FORBIDDEN, accessSync) → xóa sạch, không giữ dữ liệu phòng cũ.
import { useEffect } from 'react';
import { create } from 'zustand';
import { api } from '../api/endpoints';
import { realtime } from '../api/realtime';
import type { AppBlockEvent, AppPolicy, ClassSession, Participant, ParticipantsEvent, SessionEvent } from '../api/types';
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
  /** v1.8: người vào buổi đang mở (phòng chờ + đã vào); null = chưa tải / Server chưa hỗ trợ. */
  participants: Participant[] | null;
  /** Buổi mà `participants` thuộc về. */
  participantsSessionId: number | null;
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
  participants: null,
  participantsSessionId: null,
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
  const session = e.active ? e.session : null;
  // Buổi kết thúc / đổi buổi → bỏ danh sách người vào của buổi cũ (buổi mới tải lại qua listener trong feed).
  const keep = session != null && session.id === get().participantsSessionId;
  set({
    ...(keep ? {} : { participants: null, participantsSessionId: null }),
    session,
    presentCount: e.presentCount ?? e.session?.presentCount ?? 0,
    totalComputers: e.totalComputers ?? e.session?.totalComputers ?? null,
    sessionLoaded: true,
  });
}

/** v1.8: cập nhật danh sách người vào (REST admit/reject trả cả danh sách, hoặc topic participants). */
export function setParticipants(roomId: number, sessionId: number | null, list: Participant[]) {
  const st = get();
  if (st.roomId !== roomId) return;
  // Sự kiện của buổi khác buổi đang mở (vd. đến trễ sau khi kết thúc) → bỏ qua
  if (sessionId != null && st.session && st.session.id !== sessionId) return;
  if (!st.session) {
    set({ participants: [], participantsSessionId: null });
    return;
  }
  set({ participants: list, participantsSessionId: st.session.id });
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
          const keep = s != null && s.id === get().participantsSessionId;
          set({
            ...(keep ? {} : { participants: null, participantsSessionId: null }),
            session: s,
            presentCount: s?.presentCount ?? 0,
            totalComputers: s?.totalComputers ?? null,
            sessionLoaded: true,
          });
        })
        .catch((e) => {
          if (!disposed && unsupported(e)) set({ sessionUnsupported: true, sessionLoaded: true });
        });
    // v1.8: người vào buổi – tải khi có buổi mở (đổi buổi / kết nối lại); Server cũ (404/405) → để null, ẩn phần liên quan.
    // Topic chỉ đăng ký sau khi REST participants thành công: Server cũ từ chối destination lạ bằng ERROR và đóng cả kết nối STOMP.
    let offParticipants: (() => void) | null = null;
    const loadParticipants = () => {
      const sid = get().session?.id;
      if (sid == null) return;
      api
        .participants(sid)
        .then((l) => {
          if (disposed) return;
          setParticipants(roomId, sid, l);
          offParticipants ??= realtime.subscribe(`/topic/rooms/${roomId}/participants`, (e: ParticipantsEvent) =>
            setParticipants(roomId, e.sessionId ?? null, e.participants ?? []),
          );
        })
        .catch(() => {});
    };
    const loadAll = () => {
      void loadPolicy();
      void loadBlocks();
      void loadSession().then(() => !disposed && loadParticipants());
    };
    const offSessionChange = useRoomExtras.subscribe((s, prev) => {
      if (s.roomId === roomId && s.session?.id !== prev.session?.id && s.session) loadParticipants();
    });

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
      offSessionChange();
      offParticipants?.();
      offForbidden();
      offAccess();
    };
  }, [roomId]);
}

onBeforeLogout(() => set({ roomId: null, ...EMPTY }));

const seated = (p: Participant) => p.status === 'ADMITTED' && !p.leftAt;
/** v1.8: người đang ngồi máy này trong buổi đang mở (đã được cho vào, chưa rời) – thẻ máy / sơ đồ. */
export const usePersonAt = (computerId: number) =>
  useRoomExtras((s) => s.participants?.find((p) => p.computerId === computerId && seated(p)) ?? null);
/** Có ít nhất 1 người đang ngồi máy → thẻ máy chừa dòng tên để các thẻ thẳng hàng. */
export const useAnySeated = () => useRoomExtras((s) => !!s.participants?.some(seated));
/** v1.13 (18.6): ngoại lệ kiểm soát ứng dụng của máy (null = không có / Server cũ) – huy hiệu "Ngoại lệ" trên thẻ máy. */
export const useAppExceptionOf = (computerId: number) => useRoomExtras((s) => s.policy?.exceptions?.find((e) => e.computerId === computerId) ?? null);
