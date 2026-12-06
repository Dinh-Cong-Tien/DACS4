// v1.18 – tìm phòng máy trong ô chọn phòng: không phân biệt hoa thường / dấu tiếng Việt, mọi từ đều phải khớp
// (tên phòng, dải IP, mô tả, giảng viên phụ trách).
import type { Room } from '../api/types';

/** Từ bao nhiêu phòng thì hiện ô tìm kiếm. */
export const ROOM_SEARCH_MIN = 6;

export function fold(s: string): string {
  return s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .toLowerCase();
}

type Searchable = Pick<Room, 'roomName'> & Partial<Pick<Room, 'ipSubnet' | 'description' | 'teacherUsernames'>>;

function haystack(r: Searchable): string {
  return fold([r.roomName, r.ipSubnet ?? '', r.description ?? '', ...(r.teacherUsernames ?? [])].join(' '));
}

/** Truy vấn rỗng → giữ nguyên. Phòng có TÊN khớp (bắt đầu bằng từ đầu tiên) lên trước, còn lại giữ thứ tự gốc. */
export function searchRooms<T extends Searchable>(rooms: readonly T[], query: string): T[] {
  const words = fold(query).split(/\s+/).filter(Boolean);
  if (!words.length) return [...rooms];
  const hit = rooms.filter((r) => {
    const h = haystack(r);
    return words.every((w) => h.includes(w));
  });
  const first = words[0];
  const starts = (r: T) => fold(r.roomName).split(/[\s\-–_.]+/).some((t) => t.startsWith(first));
  return [...hit.filter(starts), ...hit.filter((r) => !starts(r))];
}
