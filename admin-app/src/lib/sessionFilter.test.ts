import { describe, expect, it } from 'vitest';
import { isEmptySession, splitEmptySessions } from './sessionFilter';

const S = (o: Partial<{ id: number; endedAt: string | null; presentCount: number | null; participantCount: number | null }>) => ({
  id: 1,
  endedAt: '2026-12-05T10:00:00',
  presentCount: 0,
  participantCount: 0,
  ...o,
});

describe('isEmptySession', () => {
  it('đã kết thúc, 0 có mặt, 0 người vào → trống', () => {
    expect(isEmptySession(S({}))).toBe(true);
  });
  it('đang diễn ra → không bao giờ trống', () => {
    expect(isEmptySession(S({ endedAt: null }))).toBe(false);
  });
  it('có máy có mặt → không trống', () => {
    expect(isEmptySession(S({ presentCount: 1 }))).toBe(false);
  });
  it('không máy nào nhưng có người vào bằng mã phòng → không trống', () => {
    expect(isEmptySession(S({ participantCount: 2 }))).toBe(false);
  });
  it('Server cũ không có presentCount → không ẩn nhầm', () => {
    expect(isEmptySession(S({ presentCount: null }))).toBe(false);
    expect(isEmptySession({ endedAt: 'x' } as never)).toBe(false);
  });
  it('participantCount thiếu (Server trước v1.8) → coi như 0', () => {
    expect(isEmptySession(S({ participantCount: null }))).toBe(true);
  });
});

describe('splitEmptySessions', () => {
  const list = [S({ id: 1 }), S({ id: 2, presentCount: 3 }), S({ id: 3, endedAt: null }), S({ id: 4 })];
  it('ẩn buổi trống, giữ thứ tự, đếm số đã ẩn', () => {
    const r = splitEmptySessions(list, false);
    expect(r.rows.map((s) => s.id)).toEqual([2, 3]);
    expect(r.emptyCount).toBe(2);
  });
  it('showEmpty → hiện tất cả, vẫn đếm', () => {
    const r = splitEmptySessions(list, true);
    expect(r.rows.map((s) => s.id)).toEqual([1, 2, 3, 4]);
    expect(r.emptyCount).toBe(2);
  });
  it('danh sách rỗng', () => {
    expect(splitEmptySessions([], false)).toEqual({ rows: [], emptyCount: 0 });
  });
});
