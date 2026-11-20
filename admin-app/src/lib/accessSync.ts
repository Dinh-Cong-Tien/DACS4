// Đồng bộ quyền theo phòng (v1.5): GET /auth/me + GET /rooms → authStore.access, danh sách phòng,
// phòng đang xem (fallback khi lastRoomId không còn được phép), bộ lọc topic STOMP, dừng phát bài giảng.
// Đồng thời là NƠI DUY NHẤT xử lý sự kiện ROOM_FORBIDDEN (toast + tải lại).
import { api } from '../api/endpoints';
import { errorMessage } from '../api/http';
import { realtime } from '../api/realtime';
import type { MeResponse, Room } from '../api/types';
import { toast } from '../components/ui';
import { useAuth } from '../store/authStore';
import { stopBroadcast, useBroadcast } from '../store/broadcastStore';
import { useComputers } from '../store/computerStore';
import { ROOM_FORBIDDEN_MESSAGE, emitAccessChanged, onRoomForbidden, pickRoom, type ForbiddenContext } from './roomAccess';
import { loadSettings, saveSettings } from './settings';

export interface AccessSnapshot {
  rooms: Room[];
  /** null = mọi phòng (ADMIN). */
  allowed: ReadonlySet<number> | null;
}

/** Áp kết quả /auth/me + /rooms lên các store. Tách riêng để kiểm thử không cần mạng. */
export function applyAccess(me: MeResponse | null, rooms: Room[], opts: { announceSwitch?: boolean } = {}): AccessSnapshot {
  const auth = useAuth.getState();
  if (!auth.token) return { rooms, allowed: null };
  if (me) {
    const allRooms = me.allRooms === true || me.role === 'ROLE_ADMIN';
    auth.setAccess({ roomIds: me.roomIds ?? rooms.map((r) => r.id), allRooms });
    // Vai trò đổi giữa phiên (ADMIN ↔ TEACHER) → cập nhật để ẩn/hiện chức năng ngay.
    const u = auth.user;
    if (u && (u.role !== me.role || u.fullName !== me.fullName)) {
      useAuth.setState({ user: { ...u, role: me.role, fullName: me.fullName } });
    }
  }
  const access = useAuth.getState().access;
  const admin = access?.allRooms ?? useAuth.getState().user?.role === 'ROLE_ADMIN';
  const allowed: ReadonlySet<number> | null = admin ? null : new Set(rooms.map((r) => r.id));

  const st = useComputers.getState();
  st.setRooms(rooms);
  const cur = st.roomId;
  const last = loadSettings().lastRoomId;
  const pick = pickRoom(rooms, cur, last);
  if (pick == null) {
    st.clearRoom();
  } else if (pick !== cur) {
    st.setRoom(pick);
    if (pick !== last) saveSettings({ lastRoomId: pick });
    if (cur != null && opts.announceSwitch) {
      const name = rooms.find((r) => r.id === pick)?.roomName ?? `#${pick}`;
      toast('info', 'Đã chuyển phòng máy', `Phòng đang xem không còn được phân công – chuyển sang ${name}.`);
    }
  }

  realtime.setAllowedRooms(allowed);
  // Đang phát bài giảng cho phòng vừa bị thu hồi: Server đã dừng buổi phát → dừng chụp màn hình, không gọi REST.
  const b = useBroadcast.getState();
  if (allowed && b.roomId != null && !allowed.has(b.roomId) && (b.phase === 'live' || b.phase === 'starting')) {
    void stopBroadcast(false);
  }
  emitAccessChanged(allowed);
  return { rooms, allowed };
}

// Gộp các lần gọi chồng nhau (nhiều 403 cùng lúc → chỉ 1 cặp request đang chạy, chạy lại 1 lần sau đó).
let inFlight: Promise<void> | null = null;
let rerun = false;
let rerunAnnounce = false;

/**
 * Tải lại /auth/me + /rooms. `announceSwitch`: báo toast khi phải chuyển phòng do bị thu hồi;
 * `silent`: không báo lỗi mạng (làm mới định kỳ).
 */
export function refreshAccess(opts: { announceSwitch?: boolean; silent?: boolean } = {}): Promise<void> {
  if (inFlight) {
    rerun = true;
    rerunAnnounce ||= !!opts.announceSwitch;
    return inFlight;
  }
  inFlight = (async () => {
    try {
      // /auth/me lỗi (Server cũ chưa có roomIds...) không chặn danh sách phòng.
      const [me, rooms] = await Promise.all([api.me().catch(() => null), api.rooms()]);
      applyAccess(me, rooms, opts);
    } catch (e) {
      if (useAuth.getState().token && !opts.silent) toast('error', 'Không tải được danh sách phòng', errorMessage(e));
    } finally {
      inFlight = null;
      if (rerun && useAuth.getState().token) {
        const announce = rerunAnnounce;
        rerun = false;
        rerunAnnounce = false;
        void refreshAccess({ announceSwitch: announce });
      }
    }
  })();
  return inFlight;
}

const TOAST_GAP_MS = 5000;
let lastToastAt = -Infinity;

/** Trình xử lý ROOM_FORBIDDEN duy nhất (toast tối đa 1 lần / 5 s, tải lại quyền). */
export function handleRoomForbidden(ctx: ForbiddenContext, now = Date.now()) {
  if (!useAuth.getState().token) return;
  if (now - lastToastAt >= TOAST_GAP_MS) {
    lastToastAt = now;
    toast(
      'error',
      ROOM_FORBIDDEN_MESSAGE,
      ctx.source === 'stomp'
        ? 'Máy chủ từ chối nhận dữ liệu realtime của phòng này. Danh sách phòng đã được tải lại.'
        : `${ctx.message && ctx.message !== ROOM_FORBIDDEN_MESSAGE ? ctx.message + ' · ' : ''}Danh sách phòng được phân công đã được tải lại.`,
    );
  }
  void refreshAccess({ announceSwitch: true });
}

/** Gắn 1 lần trong AppShell. */
export function initRoomAccess(): () => void {
  return onRoomForbidden((ctx) => handleRoomForbidden(ctx));
}

/** Chỉ dùng trong kiểm thử. */
export function __resetAccessSync() {
  inFlight = null;
  rerun = false;
  rerunAnnounce = false;
  lastToastAt = -Infinity;
}
