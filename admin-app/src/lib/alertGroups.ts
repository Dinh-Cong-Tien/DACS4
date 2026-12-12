// FT-07 – lọc + gộp cảnh báo tài nguyên trùng (cùng máy, cùng chỉ số) để danh sách không bị lặp.
import type { AlertMetric, ResourceAlert } from '../api/types';
import { matchesText } from './textSearch';

export interface AlertRow {
  alert: ResourceAlert;
  /** Số cảnh báo cùng máy + chỉ số được gộp vào dòng này (1 = không gộp). */
  count: number;
  /** id các cảnh báo đang mở chưa xác nhận trong nhóm (để "Xác nhận" cả nhóm). */
  unackedIds: number[];
}

export function filterAlerts(rows: ResourceAlert[], f: { metric: AlertMetric | 'ALL'; query: string }): ResourceAlert[] {
  return rows.filter((r) => (f.metric === 'ALL' || r.metric === f.metric) && matchesText(f.query, [r.computerName]));
}

const unacked = (r: ResourceAlert) => r.status === 'OPEN' && !r.acknowledgedBy;

/**
 * Gộp theo (máy, chỉ số): dòng đại diện = cảnh báo mới nhất, ưu tiên cảnh báo còn mở. Giữ thứ tự xuất hiện của nhóm
 * (danh sách từ Server đã sắp mới nhất trước).
 */
export function groupAlerts(rows: ResourceAlert[], group: boolean): AlertRow[] {
  if (!group) return rows.map((a) => ({ alert: a, count: 1, unackedIds: unacked(a) ? [a.id] : [] }));
  const byKey = new Map<string, AlertRow>();
  const order: string[] = [];
  for (const a of rows) {
    const k = `${a.computerId}:${a.metric}`;
    const g = byKey.get(k);
    if (!g) {
      byKey.set(k, { alert: a, count: 1, unackedIds: unacked(a) ? [a.id] : [] });
      order.push(k);
      continue;
    }
    g.count++;
    if (unacked(a)) g.unackedIds.push(a.id);
    if (g.alert.status !== 'OPEN' && a.status === 'OPEN') g.alert = a;
  }
  return order.map((k) => byKey.get(k)!);
}
