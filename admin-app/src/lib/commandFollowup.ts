// FT-04 – sau lệnh Khóa / Mở khóa hàng loạt: cho Hoàn tác trong 10 giây và kiểm tra máy nào chưa đổi trạng thái.
import type { Computer } from '../api/types';

/** Thời gian cho phép Hoàn tác (toast hiện trong khoảng này). */
export const UNDO_MS = 10_000;
/** Chờ Agent báo trạng thái mới rồi mới kết luận máy "chưa nhận lệnh". */
export const CONFIRM_AFTER_MS = 6_000;

function lockOn(c: Computer): boolean {
  return c.status === 'LOCKED' || (c.status === 'OFFLINE' && !!c.lockRequested);
}

/**
 * Máy đã được gửi lệnh nhưng trạng thái hiện tại vẫn chưa khớp. Máy ngoại tuyến bỏ qua (lệnh đã được ghi nhớ,
 * áp dụng khi máy kết nối lại); máy đang thi bỏ qua (khóa bị hoãn tới khi hết giờ thi).
 */
export function unconfirmed(computers: Record<number, Computer | undefined>, ids: number[], wantLocked: boolean): number[] {
  return ids.filter((id) => {
    const c = computers[id];
    if (!c || c.status === 'OFFLINE' || c.status === 'IN_EXAM') return false;
    return lockOn(c) !== wantLocked;
  });
}
