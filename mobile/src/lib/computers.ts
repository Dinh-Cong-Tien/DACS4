// Gộp sự kiện realtime vào danh sách máy (thuần – có test).
import type { Computer, ComputerEvent, ComputerStatus, MetricsEvent, StatusEvent } from '../api/types';

export function applyStatus(list: Computer[], ev: StatusEvent, roomId: number): Computer[] {
  const i = list.findIndex((c) => c.id === ev.computerId);
  if (i < 0) {
    // Máy mới đăng ký vào đúng phòng → thêm thẻ (docs/03 Mục 6)
    if (ev.roomId !== roomId) return list;
    const added: Computer = {
      id: ev.computerId,
      roomId: ev.roomId,
      computerName: ev.computerName,
      ipAddress: ev.ipAddress,
      macAddress: '',
      status: ev.status,
      specs: null,
      lastHeartbeat: ev.timestamp,
      latestMetrics: null,
      lockRequested: ev.lockRequested ?? null,
    };
    return sortComputers([...list, added]);
  }
  const old = list[i];
  // Máy chuyển sang phòng khác → bỏ khỏi danh sách phòng này
  if (ev.roomId != null && ev.roomId !== roomId) return list.filter((c) => c.id !== ev.computerId);
  const next: Computer = {
    ...old,
    status: ev.status,
    ipAddress: ev.ipAddress || old.ipAddress,
    computerName: ev.computerName || old.computerName,
    lockRequested: ev.lockRequested ?? (ev.status === 'LOCKED' ? true : ev.status === 'ONLINE' ? false : old.lockRequested),
    latestMetrics: ev.status === 'OFFLINE' ? null : old.latestMetrics,
    activeApp: ev.status === 'OFFLINE' ? null : old.activeApp,
    idleSeconds: ev.status === 'OFFLINE' ? null : old.idleSeconds,
  };
  const copy = list.slice();
  copy[i] = next;
  return copy;
}

export function applyMetrics(list: Computer[], ev: MetricsEvent): Computer[] {
  const i = list.findIndex((c) => c.id === ev.computerId);
  if (i < 0) return list;
  const old = list[i];
  const copy = list.slice();
  copy[i] = {
    ...old,
    latestMetrics: { cpuPercent: ev.cpuPercent, ramPercent: ev.ramPercent, diskPercent: ev.diskPercent },
    activeApp: ev.activeApp !== undefined ? ev.activeApp : old.activeApp,
    idleSeconds: ev.idleSeconds !== undefined ? ev.idleSeconds : old.idleSeconds,
  };
  return copy;
}

/** POWER_SCHEDULED / POWER_CANCELLED → cập nhật `pendingPower` (đồng hồ đếm ngược trên thẻ). */
export function applyEvent(list: Computer[], ev: ComputerEvent): Computer[] {
  if (ev.type !== 'POWER_SCHEDULED' && ev.type !== 'POWER_CANCELLED') return list;
  const i = list.findIndex((c) => c.id === ev.computerId);
  if (i < 0) return list;
  const copy = list.slice();
  copy[i] = {
    ...list[i],
    pendingPower: ev.type === 'POWER_SCHEDULED' && ev.action && ev.executeAt ? { action: ev.action, executeAt: ev.executeAt } : null,
  };
  return copy;
}

/** Sắp tên máy theo số tự nhiên: PC2 trước PC10. */
export function sortComputers(list: Computer[]): Computer[] {
  return [...list].sort((a, b) => a.computerName.localeCompare(b.computerName, 'vi', { numeric: true }));
}

export type StatusFilter = 'ALL' | ComputerStatus;

export function countByStatus(list: Computer[]): Record<StatusFilter, number> {
  const out: Record<StatusFilter, number> = { ALL: list.length, ONLINE: 0, OFFLINE: 0, LOCKED: 0, IN_EXAM: 0 };
  for (const c of list) out[c.status]++;
  return out;
}

/** v1.19: bỏ dấu tiếng Việt + chữ thường – "nguyen" khớp "Nguyễn", dạng Unicode tổ hợp khớp dạng dựng sẵn. */
export function fold(s: string): string {
  return s.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'D').toLowerCase();
}

export function filterComputers(list: Computer[], status: StatusFilter, query: string): Computer[] {
  const q = fold(query.trim());
  return list.filter(
    (c) =>
      (status === 'ALL' || c.status === status) &&
      (!q ||
        fold(c.computerName).includes(q) ||
        c.ipAddress.includes(q) ||
        fold(c.windowsUser ?? '').includes(q)),
  );
}

/**
 * v1.19: nút "Chọn tất cả / Bỏ chọn" theo các máy ĐANG HIỆN (sau lọc). Trước đây so `selected.size === visible.length`
 * → chọn 3 máy rồi đổi bộ lọc sang 3 máy khác thì nút ghi "Bỏ chọn" dù chưa chọn máy nào đang hiện, bấm thì xóa luôn
 * cả 3 máy đã chọn. Giờ: đã chọn hết máy đang hiện → bỏ chọn các máy đó; còn lại → thêm các máy đang hiện, giữ máy đã chọn khác.
 */
export function allSelected(selected: ReadonlySet<number>, visibleIds: readonly number[]): boolean {
  return visibleIds.length > 0 && visibleIds.every((id) => selected.has(id));
}

export function toggleSelectAll(selected: ReadonlySet<number>, visibleIds: readonly number[]): Set<number> {
  const next = new Set(selected);
  if (allSelected(selected, visibleIds)) for (const id of visibleIds) next.delete(id);
  else for (const id of visibleIds) next.add(id);
  return next;
}

/** Máy online được tính cho lệnh (ONLINE / LOCKED / IN_EXAM). */
export const isUp = (c: Pick<Computer, 'status'>) => c.status !== 'OFFLINE';
