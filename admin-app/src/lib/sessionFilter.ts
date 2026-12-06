// v1.18 – "buổi trống": đã kết thúc mà không máy nào có mặt (kể cả sửa tay) và không ai vào bằng mã phòng.
// Thường do bấm nhầm Bắt đầu/Kết thúc hoặc kiểm thử – mặc định ẩn khỏi danh sách để báo cáo gọn.
import type { ClassSession } from '../api/types';

/** Server cũ không trả presentCount → không biết → coi là KHÔNG trống (không ẩn nhầm). */
export function isEmptySession(s: Pick<ClassSession, 'endedAt' | 'presentCount' | 'participantCount'>): boolean {
  if (!s.endedAt) return false;
  if (s.presentCount == null) return false;
  return s.presentCount === 0 && (s.participantCount ?? 0) === 0;
}

export interface SessionSplit<T> {
  /** Danh sách để hiện (đã bỏ buổi trống khi showEmpty = false). */
  rows: T[];
  /** Số buổi trống trong danh sách gốc. */
  emptyCount: number;
}

export function splitEmptySessions<T extends Pick<ClassSession, 'endedAt' | 'presentCount' | 'participantCount'>>(
  list: readonly T[],
  showEmpty: boolean,
): SessionSplit<T> {
  let emptyCount = 0;
  const rows: T[] = [];
  for (const s of list) {
    const empty = isEmptySession(s);
    if (empty) emptyCount++;
    if (!empty || showEmpty) rows.push(s);
  }
  return { rows, emptyCount };
}

const KEY = 'labmaster.showEmptySessions';

/** Lựa chọn "Hiện buổi trống" nhớ giữa các lần mở (dùng chung trang Buổi học + Giám sát đào tạo). */
export function loadShowEmpty(): boolean {
  try {
    return localStorage.getItem(KEY) === '1';
  } catch {
    return false;
  }
}

export function saveShowEmpty(v: boolean): void {
  try {
    if (v) localStorage.setItem(KEY, '1');
    else localStorage.removeItem(KEY);
  } catch {
    /* bỏ qua */
  }
}
