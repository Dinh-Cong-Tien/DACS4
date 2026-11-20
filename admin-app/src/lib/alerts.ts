// Cập nhật danh sách cảnh báo tài nguyên theo sự kiện /topic/alerts (hàm thuần, có test).
import type { ResourceAlert, ResourceAlertEvent } from '../api/types';

export interface AlertListFilter {
  status: 'OPEN' | 'ALL';
  computerId?: number;
}

/**
 * OPENED → thêm đầu danh sách (nếu khớp bộ lọc máy và chưa có); RESOLVED → bỏ khỏi danh sách "Đang mở",
 * cập nhật ở chế độ "Tất cả"; ACKED → cập nhật người xác nhận.
 */
export function applyAlertEvent(list: ResourceAlert[], ev: ResourceAlertEvent, f: AlertListFilter): ResourceAlert[] {
  const a = ev.alert;
  if (f.computerId != null && a.computerId !== f.computerId) return list;
  const i = list.findIndex((x) => x.id === a.id);
  if (ev.event === 'RESOLVED' && f.status === 'OPEN') return i >= 0 ? list.filter((x) => x.id !== a.id) : list;
  if (i >= 0) {
    const next = list.slice();
    next[i] = a;
    return next;
  }
  if (ev.event === 'OPENED' || f.status === 'ALL') {
    return [a, ...list].sort((x, y) => (x.startedAt < y.startedAt ? 1 : x.startedAt > y.startedAt ? -1 : y.id - x.id));
  }
  return list;
}

/** Thời gian cảnh báo đã kéo dài (đang mở: tới `now`). */
export function alertDurationSeconds(a: ResourceAlert, now = Date.now()): number {
  const start = new Date(a.startedAt).getTime();
  const end = a.resolvedAt ? new Date(a.resolvedAt).getTime() : now;
  return Number.isFinite(start) && Number.isFinite(end) ? Math.max(0, (end - start) / 1000) : 0;
}
