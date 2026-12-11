import { create } from 'zustand';
import type { ComputerStatus, ThumbnailEvent } from '../api/types';

/**
 * Ảnh màn hình thu nhỏ của lưới giám sát (docs/03 Mục 2.7, v1.2).
 * Tách khỏi computerStore: mỗi ComputerCard chỉ select ảnh của chính nó → 1 ảnh mới chỉ re-render 1 thẻ.
 * Bộ nhớ có giới hạn: mỗi máy giữ đúng 1 ảnh (data URL), đổi phòng / tắt lưới thì xóa hết.
 */
export interface Thumb {
  /** data:image/jpeg;base64,... */
  src: string;
  /** Thời điểm ảnh được chụp/nhận (epoch ms, theo đồng hồ máy giáo viên). */
  at: number;
}

interface ThumbState {
  /** Phòng đang theo dõi; null = lưới đang tắt. */
  roomId: number | null;
  /** Lúc bắt đầu theo dõi (để phân biệt "đang chờ hình" với "không có tín hiệu"). */
  since: number;
  /** Đồng hồ dùng chung, tăng mỗi giây khi đang theo dõi. */
  now: number;
  items: Record<number, Thumb>;
  /** v1.7: băng thông ảnh nhận được trong 10 s gần nhất (KB/s, đã quy từ base64 về byte JPEG). */
  kbps: number;
}

export const useThumbs = create<ThumbState>(() => ({ roomId: null, since: 0, now: Date.now(), items: {}, kbps: 0 }));

// ---------------- Băng thông (v1.7) ----------------
/** Cửa sổ trượt tính băng thông. */
export const BANDWIDTH_WINDOW_MS = 10_000;
let received: { at: number; bytes: number }[] = [];

/** Số byte JPEG thật của chuỗi base64 (bỏ phần đệm '='). */
export function base64Bytes(b64: string): number {
  const pad = b64.endsWith('==') ? 2 : b64.endsWith('=') ? 1 : 0;
  return Math.max(0, Math.floor((b64.length * 3) / 4) - pad);
}

/** KB/s trung bình trong cửa sổ `windowMs` kết thúc tại `now` – hàm thuần để test. */
export function bandwidthKbps(samples: readonly { at: number; bytes: number }[], now: number, windowMs = BANDWIDTH_WINDOW_MS): number {
  const from = now - windowMs;
  let sum = 0;
  for (const s of samples) if (s.at > from && s.at <= now) sum += s.bytes;
  return Math.round(sum / 1024 / (windowMs / 1000));
}

/** Không có ảnh mới quá 15 s trong khi máy online → coi như mất tín hiệu (Agent gửi keyframe ít nhất mỗi 10 s). */
export const THUMB_STALE_MS = 15_000;
/** Ảnh nhận trong vòng 4 s → hiện chấm "trực tiếp" thay vì "x giây trước". */
export const THUMB_LIVE_MS = 4_000;

export type ThumbKind = 'off' | 'offline' | 'waiting' | 'nosignal' | 'live' | 'recent' | 'stale';

/** Trạng thái hiển thị ô ảnh của 1 máy – hàm thuần để test. */
export function thumbKind(
  thumb: Thumb | undefined,
  status: ComputerStatus,
  now: number,
  since: number,
  active = true,
): { kind: ThumbKind; ageSec: number } {
  if (!active) return { kind: 'off', ageSec: 0 };
  if (status === 'OFFLINE') return { kind: 'offline', ageSec: 0 };
  if (!thumb) return { kind: now - since > THUMB_STALE_MS ? 'nosignal' : 'waiting', ageSec: 0 };
  const age = Math.max(0, now - thumb.at);
  const ageSec = Math.floor(age / 1000);
  if (age > THUMB_STALE_MS) return { kind: 'stale', ageSec };
  return { kind: age <= THUMB_LIVE_MS ? 'live' : 'recent', ageSec };
}

/** Giữ ảnh mới hơn (snapshot REST về sau có thể cũ hơn ảnh STOMP đã nhận trong lúc chờ). */
export function newerThumb(prev: Thumb | undefined, next: Thumb): Thumb {
  return prev && prev.at > next.at ? prev : next;
}

/** Server trả ISO không múi giờ (giờ máy chủ, cùng LAN); hỏng hoặc ở tương lai → dùng `now`. */
export function parseThumbTime(iso: string | null | undefined, now: number): number {
  const t = iso ? new Date(iso).getTime() : NaN;
  return Number.isFinite(t) ? Math.min(t, now) : now;
}

export const toDataUrl = (b64: string) => `data:image/jpeg;base64,${b64}`;

// ---------------- Cập nhật ----------------

let pending: Thumb[] = [];
let pendingIds: number[] = [];
let pendingRoom: number | null = null;
let rafId = 0;

function flush() {
  rafId = 0;
  const st = useThumbs.getState();
  if (!pending.length || pendingRoom !== st.roomId) {
    pending = [];
    pendingIds = [];
    return;
  }
  const items = { ...st.items };
  pendingIds.forEach((id, i) => (items[id] = newerThumb(items[id], pending[i])));
  pending = [];
  pendingIds = [];
  useThumbs.setState({ items });
}

/** Ảnh từ STOMP: gom theo requestAnimationFrame (40 máy × 0,5 ảnh/s). Thời điểm = lúc nhận. */
export function queueThumb(roomId: number, e: ThumbnailEvent) {
  if (useThumbs.getState().roomId !== roomId || !e?.jpegBase64) return;
  if (pendingRoom !== roomId) {
    pending = [];
    pendingIds = [];
    pendingRoom = roomId;
  }
  pendingIds.push(e.computerId);
  const at = Date.now();
  pending.push({ src: toDataUrl(e.jpegBase64), at });
  received.push({ at, bytes: base64Bytes(e.jpegBase64) });
  if (!rafId) rafId = requestAnimationFrame(flush);
}

/**
 * Ảnh mới nhất Server đang giữ (GET .../thumbnails) – chỉ ghi khi mới hơn ảnh đang có.
 * v1.19: `requestedAt` = lúc gửi GET (đồng hồ máy giáo viên). Ảnh STOMP nhận SAU lúc đó chắc chắn không cũ hơn
 * snapshot → giữ, không so giờ Server (lệch đồng hồ: Server nhanh hơn vài giây là snapshot cũ "thắng" ảnh STOMP mới).
 */
export function applyThumbSnapshot(roomId: number, list: ThumbnailEvent[], requestedAt?: number) {
  const st = useThumbs.getState();
  if (st.roomId !== roomId) return;
  const now = Date.now();
  const items = { ...st.items };
  for (const e of list) {
    if (!e?.jpegBase64) continue;
    const prev = items[e.computerId];
    const next = { src: toDataUrl(e.jpegBase64), at: parseThumbTime(e.timestamp, now) };
    if (requestedAt == null) items[e.computerId] = newerThumb(prev, next);
    // ảnh nhận trước lúc gửi GET (vd. trước khi mất kết nối) không mới hơn ảnh Server đang giữ → thay
    else if (!prev || prev.at < requestedAt) items[e.computerId] = next;
  }
  useThumbs.setState({ items });
}

/** Bắt đầu theo dõi phòng (null = tắt). Luôn xóa ảnh cũ. */
export function resetThumbs(roomId: number | null) {
  pending = [];
  pendingIds = [];
  const now = Date.now();
  received = [];
  useThumbs.setState({ roomId, since: now, now, items: {}, kbps: 0 });
}

export function dropThumb(computerId: number) {
  const st = useThumbs.getState();
  if (!st.items[computerId]) return;
  const items = { ...st.items };
  delete items[computerId];
  useThumbs.setState({ items });
}

export const tickThumbClock = () => {
  const now = Date.now();
  received = received.filter((s) => s.at > now - BANDWIDTH_WINDOW_MS);
  useThumbs.setState({ now, kbps: bandwidthKbps(received, now) });
};
