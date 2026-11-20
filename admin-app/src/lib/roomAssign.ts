// Phân công phòng cho giáo viên (v1.5, trang Quản trị): hàm thuần dùng cho bảng và hộp thoại.
import { api } from '../api/endpoints';
import type { AdminUser, Room, UserRooms } from '../api/types';

export type RoomScope =
  | { kind: 'all' }
  | { kind: 'unknown' }
  | { kind: 'none' }
  | { kind: 'some'; rooms: { id: number; name: string }[] };

/** Cột "Phòng phụ trách": ADMIN → tất cả phòng; giáo viên → tên các phòng được gán (id lạ hiện "#id"). */
export function roomScope(user: Pick<AdminUser, 'role' | 'roomIds'>, rooms: readonly Pick<Room, 'id' | 'roomName'>[]): RoomScope {
  if (user.role === 'ROLE_ADMIN') return { kind: 'all' };
  if (!user.roomIds) return { kind: 'unknown' };
  if (user.roomIds.length === 0) return { kind: 'none' };
  const names = new Map(rooms.map((r) => [r.id, r.roomName]));
  return {
    kind: 'some',
    rooms: normalizeRoomIds(user.roomIds)
      .map((id) => ({ id, name: names.get(id) ?? `#${id}` }))
      .sort((a, b) => a.name.localeCompare(b.name, 'vi', { numeric: true })),
  };
}

/** Bỏ trùng, sắp tăng dần. */
export function normalizeRoomIds(ids: Iterable<number>): number[] {
  return [...new Set(ids)].filter((n) => Number.isInteger(n) && n > 0).sort((a, b) => a - b);
}

export function toggleRoom(sel: ReadonlySet<number>, id: number): Set<number> {
  const next = new Set(sel);
  if (next.has(id)) next.delete(id);
  else next.add(id);
  return next;
}

export function allSelected(sel: ReadonlySet<number>, rooms: readonly { id: number }[]): boolean {
  return rooms.length > 0 && rooms.every((r) => sel.has(r.id));
}

/** "Chọn tất cả / Bỏ chọn": đã chọn hết → bỏ hết; ngược lại → chọn hết. */
export function toggleAllRooms(sel: ReadonlySet<number>, rooms: readonly { id: number }[]): Set<number> {
  return allSelected(sel, rooms) ? new Set() : new Set(rooms.map((r) => r.id));
}

/** Chỉ giữ id phòng còn tồn tại (phòng đã xóa sẽ bị Server trả 400). */
export function selectionForSave(sel: ReadonlySet<number>, rooms: readonly { id: number }[]): number[] {
  const exists = new Set(rooms.map((r) => r.id));
  return normalizeRoomIds([...sel].filter((id) => exists.has(id)));
}

/** Lưu phân công: PUT /users/{id}/rooms (thay thế toàn bộ). */
export function saveRoomAssignment(userId: number, sel: ReadonlySet<number>, rooms: readonly { id: number }[]): Promise<UserRooms> {
  return api.setUserRooms(userId, selectionForSave(sel, rooms));
}
