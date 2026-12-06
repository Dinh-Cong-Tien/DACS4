// Phân quyền theo phòng (v1.5, docs/06 Mục 4c): hàm thuần + kênh sự kiện dùng chung.
// Mọi lỗi 403 ROOM_FORBIDDEN (REST) và STOMP ERROR sau khi đã kết nối đều đi qua `emitRoomForbidden`;
// một trình xử lý duy nhất (`lib/accessSync.ts`) hiện toast + tải lại `/auth/me` và `/rooms`.

export const ROOM_FORBIDDEN = 'ROOM_FORBIDDEN';
export const NO_ROOM_TITLE = 'Bạn chưa được phân công phòng máy nào';
export const NO_ROOM_MESSAGE = 'Bạn chưa được phân công phòng máy nào. Liên hệ quản trị viên.';
export const ROOM_FORBIDDEN_MESSAGE = 'Bạn không được phân công phòng máy này';

export interface ForbiddenContext {
  source: 'rest' | 'stomp';
  url?: string;
  message?: string;
  roomId?: number;
  computerId?: number;
  examId?: number;
}

/** Thân lỗi 403 có mã ROOM_FORBIDDEN (docs/03 Mục 0 dùng trường `error`; chấp nhận cả `code`). */
export function isRoomForbidden(status: number | undefined, data: unknown): boolean {
  if (status !== 403 || !data || typeof data !== 'object') return false;
  const d = data as { error?: unknown; code?: unknown };
  return d.error === ROOM_FORBIDDEN || d.code === ROOM_FORBIDDEN;
}

/** Lấy phòng / máy / ca thi từ đường dẫn REST để biết đóng màn hình nào (Remote, lưới ảnh...). */
export function parseScope(url: string | undefined): Pick<ForbiddenContext, 'roomId' | 'computerId' | 'examId'> {
  const out: Pick<ForbiddenContext, 'roomId' | 'computerId' | 'examId'> = {};
  if (!url) return out;
  const path = url.split('?')[0];
  const m = (re: RegExp) => {
    const r = re.exec(path);
    return r ? Number(r[1]) : undefined;
  };
  const roomId = m(/\/rooms\/(\d+)(?:\/|$)/);
  const computerId = m(/\/computers\/(\d+)(?:\/|$)/);
  const examId = m(/\/exams\/(\d+)(?:\/|$)/);
  if (roomId != null) out.roomId = roomId;
  if (computerId != null) out.computerId = computerId;
  if (examId != null) out.examId = examId;
  return out;
}

/**
 * Chọn phòng hiển thị: giữ phòng đang xem nếu còn được phép → phòng dùng lần trước (lastRoomId)
 * nếu còn được phép → phòng đầu tiên được phép → null (không có phòng nào).
 */
export function pickRoom(rooms: readonly { id: number }[], current: number | null, last: number | null): number | null {
  if (current != null && rooms.some((r) => r.id === current)) return current;
  if (last != null && rooms.some((r) => r.id === last)) return last;
  return rooms[0]?.id ?? null;
}

/** `/topic/rooms/{id}/...` → id; topic khác → null. */
export function roomIdOfTopic(dest: string): number | null {
  const m = /^\/topic\/rooms\/(\d+)(?:\/|$)/.exec(dest);
  return m ? Number(m[1]) : null;
}

/** Có subscribe destination này không: topic theo phòng chỉ khi phòng nằm trong danh sách được phép (null = tất cả). */
export function shouldAttach(dest: string, allowed: ReadonlySet<number> | null): boolean {
  if (!allowed) return true;
  const roomId = roomIdOfTopic(dest);
  return roomId == null || allowed.has(roomId);
}

const REMOTE_EXTRAS_DEST = /^\/(topic\/remote\/\d+\/info|app\/remote\/\d+\/(monitor|clipboard|clipboard-get))$/;
const REMOTE_EXTRAS_IN_MESSAGE = /\/(topic\/remote\/\d+\/info|app\/remote\/\d+\/(monitor|clipboard-get|clipboard))(?![\w-])/;

/** v1.12: destination của chọn màn hình / clipboard trong Điều khiển (Server cũ không có). */
export function isRemoteExtrasDest(dest: string): boolean {
  return REMOTE_EXTRAS_DEST.test(dest);
}

/**
 * Phân loại STOMP ERROR. Trước CONNECTED → lỗi xác thực (JWT hết hạn / bị từ chối) → đăng xuất như cũ.
 * Sau CONNECTED: Server chỉ kiểm JWT lúc CONNECT, nên ERROR lúc này là SUBSCRIBE bị từ chối (phòng không được phép)
 * – trừ khi thông điệp nói rõ về token.
 */
export function classifyStompError(
  wasConnected: boolean,
  message: string | undefined,
): 'auth' | 'forbidden' | 'ack-unsupported' | 'remote-extras-unsupported' | 'quality-unsupported' {
  // v1.8.7: Server cũ (trước 27/11) chưa có /app/remote/{id}/ack → từ chối SEND. Không phải lỗi đăng nhập: thôi gửi ack.
  if (/\/app\/remote\/\d+\/ack/.test(message ?? '')) return 'ack-unsupported';
  // v1.18: Server chưa có /app/remote/{id}/quality → chỉ tắt ô chọn chất lượng, không đăng xuất / không coi là mất quyền.
  if (/\/app\/remote\/\d+\/quality(?![\w-])/.test(message ?? '')) return 'quality-unsupported';
  // v1.12: Server cũ chưa có /topic/remote/{id}/info, /app/remote/{id}/monitor | clipboard | clipboard-get
  // → không phải lỗi phòng / đăng nhập: tắt chọn màn hình + clipboard, Điều khiển vẫn chạy.
  if (REMOTE_EXTRAS_IN_MESSAGE.test(message ?? '')) return 'remote-extras-unsupported';
  if (!wasConnected) return 'auth';
  if (/jwt|token|expired|unauthori[sz]ed|hết hạn|đăng nhập/i.test(message ?? '')) return 'auth';
  return 'forbidden';
}

/** Đếm số lần xảy ra trong cửa sổ thời gian (chống vòng lặp STOMP ERROR → kết nối lại → ERROR). */
export function createBurstCounter(limit: number, windowMs: number) {
  let hits: number[] = [];
  return {
    /** Ghi 1 lần; trả về true khi đã chạm ngưỡng trong cửa sổ. */
    hit(now = Date.now()): boolean {
      hits = hits.filter((t) => now - t < windowMs);
      hits.push(now);
      return hits.length >= limit;
    },
    reset() {
      hits = [];
    },
  };
}

// ---------------- Kênh sự kiện ----------------
type ForbiddenListener = (ctx: ForbiddenContext) => void;
type AccessListener = (allowed: ReadonlySet<number> | null) => void;
const forbiddenListeners = new Set<ForbiddenListener>();
const accessListeners = new Set<AccessListener>();

export function onRoomForbidden(cb: ForbiddenListener): () => void {
  forbiddenListeners.add(cb);
  return () => forbiddenListeners.delete(cb);
}

export function emitRoomForbidden(ctx: ForbiddenContext) {
  for (const cb of [...forbiddenListeners]) {
    try {
      cb(ctx);
    } catch (e) {
      console.warn('[room-access] listener lỗi', e);
    }
  }
}

/** Danh sách phòng được phép vừa thay đổi (null = tất cả – ADMIN). */
export function onAccessChanged(cb: AccessListener): () => void {
  accessListeners.add(cb);
  return () => accessListeners.delete(cb);
}

export function emitAccessChanged(allowed: ReadonlySet<number> | null) {
  for (const cb of [...accessListeners]) {
    try {
      cb(allowed);
    } catch (e) {
      console.warn('[room-access] listener lỗi', e);
    }
  }
}

// ---------------- Trạng thái "chưa có phòng" ----------------
/** Trang phụ thuộc phòng đang chọn (giáo viên không có phòng → hiện trạng thái trống, không gọi API phòng). */
const ROOM_SCOPED_TEACHER = ['/overview', '/monitor', '/alerts', '/exams', '/computers', '/sessions', '/schedules'];
/** ADMIN chưa tạo phòng nào: chỉ các trang bắt buộc chọn 1 phòng (Tổng quan hệ thống & Hẹn giờ vẫn mở được). */
const ROOM_SCOPED_ADMIN = ['/monitor', '/exams', '/sessions'];

export type NoRoomState = null | 'unassigned' | 'no-rooms';

/** Trang `pathname` có phải hiện trạng thái "không có phòng" thay cho nội dung không. */
export function noRoomState(pathname: string, admin: boolean, roomsLoaded: boolean, roomCount: number): NoRoomState {
  if (!roomsLoaded || roomCount > 0) return null;
  const scoped = admin ? ROOM_SCOPED_ADMIN : ROOM_SCOPED_TEACHER;
  if (!scoped.some((p) => pathname === p || pathname.startsWith(p + '/'))) return null;
  return admin ? 'no-rooms' : 'unassigned';
}
