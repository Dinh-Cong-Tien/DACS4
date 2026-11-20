import { describe, expect, it, vi } from 'vitest';

const setUserRooms = vi.fn(async (userId: number, roomIds: number[]) => ({ userId, roomIds }));
vi.mock('../api/endpoints', () => ({ api: { setUserRooms: (userId: number, roomIds: number[]) => setUserRooms(userId, roomIds) } }));

const { allSelected, normalizeRoomIds, roomScope, saveRoomAssignment, selectionForSave, toggleAllRooms, toggleRoom } = await import('./roomAssign');

const rooms = [
  { id: 1, roomName: 'LAB02' },
  { id: 2, roomName: 'LAB01' },
  { id: 3, roomName: 'LAB10' },
];

describe('roomScope – cột "Phòng phụ trách"', () => {
  it('ADMIN → "Tất cả phòng" (không sửa được), kể cả khi có roomIds', () => {
    expect(roomScope({ role: 'ROLE_ADMIN', roomIds: [1] }, rooms)).toEqual({ kind: 'all' });
  });
  it('giáo viên chưa phân công / Server cũ không có roomIds', () => {
    expect(roomScope({ role: 'ROLE_TEACHER', roomIds: [] }, rooms)).toEqual({ kind: 'none' });
    expect(roomScope({ role: 'ROLE_TEACHER' }, rooms)).toEqual({ kind: 'unknown' });
  });
  it('tên phòng sắp xếp tự nhiên, id lạ hiện #id, bỏ trùng', () => {
    expect(roomScope({ role: 'ROLE_TEACHER', roomIds: [3, 1, 2, 2, 99] }, rooms)).toEqual({
      kind: 'some',
      rooms: [
        { id: 99, name: '#99' },
        { id: 2, name: 'LAB01' },
        { id: 1, name: 'LAB02' },
        { id: 3, name: 'LAB10' },
      ],
    });
  });
});

describe('Hộp thoại phân công – chọn tất cả / bỏ chọn / lưu', () => {
  it('toggleRoom bật/tắt 1 phòng, không sửa tập cũ', () => {
    const a = new Set([1]);
    const b = toggleRoom(a, 2);
    expect([...b].sort()).toEqual([1, 2]);
    expect([...toggleRoom(b, 1)]).toEqual([2]);
    expect([...a]).toEqual([1]);
  });
  it('"Chọn tất cả" khi chưa đủ → chọn hết; đã đủ → "Bỏ chọn" về rỗng', () => {
    const some = new Set([1]);
    expect(allSelected(some, rooms)).toBe(false);
    const all = toggleAllRooms(some, rooms);
    expect(allSelected(all, rooms)).toBe(true);
    expect(toggleAllRooms(all, rooms).size).toBe(0);
    expect(allSelected(new Set(), [])).toBe(false);
  });
  it('lưu: PUT /users/{id}/rooms với id phòng còn tồn tại, bỏ trùng, tăng dần', async () => {
    expect(normalizeRoomIds([3, 1, 3, 0, -1])).toEqual([1, 3]);
    expect(selectionForSave(new Set([3, 42, 1]), rooms)).toEqual([1, 3]);
    const r = await saveRoomAssignment(7, new Set([3, 42, 1]), rooms);
    expect(setUserRooms).toHaveBeenCalledWith(7, [1, 3]);
    expect(r).toEqual({ userId: 7, roomIds: [1, 3] });
  });
  it('bỏ chọn hết → lưu danh sách rỗng (thu hồi mọi phòng)', async () => {
    await saveRoomAssignment(7, new Set(), rooms);
    expect(setUserRooms).toHaveBeenLastCalledWith(7, []);
  });
});
