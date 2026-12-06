import { describe, expect, it } from 'vitest';
import { fold, searchRooms } from './roomSearch';

const R = (id: number, roomName: string, extra: Record<string, unknown> = {}) => ({ id, roomName, ipSubnet: `10.0.${id}.0/24`, ...extra });
const rooms = [
  R(1, 'Phòng Lab 302 - VKU'),
  R(2, 'Phòng Thực hành Mạng A1', { description: 'Tầng 3 khu A', teacherUsernames: ['gv.nam'] }),
  R(3, 'Lab Đồ họa 105'),
  R(4, 'Phòng máy 210'),
];

describe('fold', () => {
  it('bỏ dấu, đ → d, chữ thường', () => {
    expect(fold('Phòng ĐỒ Họa')).toBe('phong do hoa');
  });
});

describe('searchRooms', () => {
  it('truy vấn rỗng / chỉ khoảng trắng → giữ nguyên thứ tự', () => {
    expect(searchRooms(rooms, '').map((r) => r.id)).toEqual([1, 2, 3, 4]);
    expect(searchRooms(rooms, '   ').map((r) => r.id)).toEqual([1, 2, 3, 4]);
  });
  it('không dấu vẫn khớp có dấu', () => {
    expect(searchRooms(rooms, 'do hoa').map((r) => r.id)).toEqual([3]);
    expect(searchRooms(rooms, 'thuc hanh').map((r) => r.id)).toEqual([2]);
  });
  it('theo số phòng', () => {
    expect(searchRooms(rooms, '302').map((r) => r.id)).toEqual([1]);
  });
  it('mọi từ đều phải khớp', () => {
    expect(searchRooms(rooms, 'lab 105').map((r) => r.id)).toEqual([3]);
    expect(searchRooms(rooms, 'lab 999')).toEqual([]);
  });
  it('khớp dải IP, mô tả, giảng viên phụ trách', () => {
    expect(searchRooms(rooms, '10.0.4').map((r) => r.id)).toEqual([4]);
    expect(searchRooms(rooms, 'tang 3').map((r) => r.id)).toEqual([2]);
    expect(searchRooms(rooms, 'gv.nam').map((r) => r.id)).toEqual([2]);
  });
  it('tên bắt đầu bằng từ tìm lên trước', () => {
    // "lab": phòng 3 có tên bắt đầu "Lab", phòng 1 có từ "Lab" ở giữa – cả hai đều "có từ bắt đầu bằng lab"
    expect(searchRooms(rooms, 'lab').map((r) => r.id)).toEqual([1, 3]);
    // "mang": chỉ phòng 2 có từ "Mạng"
    expect(searchRooms(rooms, 'mang').map((r) => r.id)).toEqual([2]);
  });
  it('khớp trong mô tả xếp sau khớp trong tên', () => {
    const list = [R(1, 'Phòng X', { description: 'gần lab' }), R(2, 'Lab Y')];
    expect(searchRooms(list, 'lab').map((r) => r.id)).toEqual([2, 1]);
  });
});
