import { useEffect } from 'react';
import { api } from '../api/endpoints';
import { realtime } from '../api/realtime';
import type { ThumbnailEvent } from '../api/types';
import { onRoomForbidden } from '../lib/roomAccess';
import { onBeforeLogout, useAuth } from '../store/authStore';
import { onStatusChange } from '../store/computerStore';
import { applyThumbSnapshot, dropThumb, queueThumb, resetThumbs, tickThumbClock } from '../store/thumbnailStore';

// start/stop phải tới Server đúng thứ tự (đổi phòng nhanh, StrictMode mount 2 lần):
// stop phòng cũ đến SAU start phòng mới thì Server có thể gỡ lượt xem vừa ghi → Agent ngừng gửi ảnh.
let queue: Promise<unknown> = Promise.resolve();
function enqueue<T>(fn: () => Promise<T>): Promise<T> {
  const next = queue.catch(() => {}).then(fn);
  queue = next.catch(() => {});
  return next;
}

/**
 * Lưới giám sát màn hình (docs/03 Mục 2.7, docs/06 Mục 3):
 * subscribe `/topic/rooms/{roomId}/thumbnails` → `start` → GET ảnh mới nhất; kết nối lại STOMP → `start` lại.
 * Đổi phòng / tắt / unmount / đăng xuất → unsubscribe + `stop`.
 */
export function useThumbnailFeed(roomId: number | null, enabled: boolean) {
  useEffect(() => {
    if (!enabled || roomId == null) {
      resetThumbs(null);
      return;
    }
    resetThumbs(roomId);
    let disposed = false;
    let stopped = false;

    const stop = (token?: string | null) => {
      if (stopped) return;
      stopped = true;
      void enqueue(() => api.thumbnailsStop(roomId, token)).catch(() => {});
    };

    let unsub = realtime.subscribe(`/topic/rooms/${roomId}/thumbnails`, (e: ThumbnailEvent) => queueThumb(roomId, e));

    const start = async () => {
      if (disposed) return;
      try {
        await enqueue(() => api.thumbnailsStart(roomId));
      } catch {
        return; // lỗi mạng / 404: thử lại ở lần kết nối sau
      }
      if (disposed) return;
      try {
        const requestedAt = Date.now();
        const list = await api.thumbnails(roomId);
        if (!disposed) applyThumbSnapshot(roomId, list, requestedAt);
      } catch {
        /* không có snapshot thì chờ ảnh qua STOMP */
      }
    };
    const offConn = realtime.onConnected(start);
    if (!realtime.isConnected) void start();

    // Máy offline → bỏ ảnh cũ (khi online lại sẽ nhận keyframe mới).
    const offStatus = onStatusChange((e) => {
      if (e.status === 'OFFLINE') dropThumb(e.computerId);
    });
    // Đăng xuất: gọi stop khi token còn hợp lệ (interceptor chạy bất đồng bộ, lúc đó token đã bị xóa).
    const offLogout = onBeforeLogout(() => stop(useAuth.getState().token));
    const clock = setInterval(tickThumbClock, 1000);
    // v1.5: phòng này bị thu hồi quyền (403 ROOM_FORBIDDEN) → dừng lưới ngay, không chờ đổi phòng;
    // Server đã gỡ lượt xem nên không gọi stop. accessSync sẽ chuyển sang phòng được phép.
    const offForbidden = onRoomForbidden((ctx) => {
      if (ctx.roomId !== roomId || disposed) return;
      disposed = true;
      stopped = true;
      unsub();
      unsub = () => {};
      resetThumbs(null);
    });

    return () => {
      disposed = true;
      clearInterval(clock);
      unsub();
      offConn();
      offStatus();
      offLogout();
      offForbidden();
      if (useAuth.getState().token) stop();
      resetThumbs(null);
    };
  }, [roomId, enabled]);
}
