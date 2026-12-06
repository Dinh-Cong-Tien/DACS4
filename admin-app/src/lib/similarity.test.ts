import { describe, expect, it } from 'vitest';
import type { SimilarityLevel, SimilarityMatch, SimilarityPair } from '../api/types';
import {
  LEVEL_LABEL,
  MATCH_PALETTE,
  SIMILARITY_PRINCIPLE,
  baselineText,
  codeLines,
  countByLevel,
  counterpart,
  defaultFile,
  fmtPct,
  groupPairs,
  lineDecorations,
  matchColor,
  matchCountByFile,
  pairKey,
  personName,
  sortPairs,
  upsertPair,
} from './similarity';

const person = (id: number) => ({ computerId: id, computerName: `PC${String(id).padStart(2, '0')}`, studentCode: `SV${id}`, studentName: `Tên ${id}` });
const pair = (a: number, b: number, level: SimilarityLevel, structural: number, over: Partial<SimilarityPair> = {}): SimilarityPair => ({
  a: person(a),
  b: person(b),
  structural,
  verbatim: structural - 0.1,
  level,
  reasons: [{ code: 'STRUCTURE', text: 'Cấu trúc giống' }],
  reviewStatus: 'PENDING',
  reviewNote: null,
  reviewedBy: null,
  reviewedAt: null,
  ...over,
});

describe('nhãn & nguyên tắc', () => {
  it('câu nguyên tắc đúng nguyên văn', () => {
    expect(SIMILARITY_PRINCIPLE).toBe('Giống nhau không có nghĩa là chép bài – bài đơn giản thường có lời giải giống nhau. Hãy xem đoạn giống rồi tự quyết định.');
  });
  it('nhãn mức', () => {
    expect(LEVEL_LABEL.HIGH).toBe('Nghi vấn cao – cần xem');
    expect(LEVEL_LABEL.REVIEW).toBe('Cần xem');
    expect(LEVEL_LABEL.LOW).toBe('Giống ở mức thường gặp');
  });
  it('phần trăm + mức nền', () => {
    expect(fmtPct(0.923)).toBe('92%');
    expect(fmtPct(null)).toBe('—');
    expect(baselineText({ median: 0.41, p90: 0.63 })).toBe('Mức giống chung của lớp: trung vị 41% · 90% số cặp dưới 63%');
    expect(baselineText(null)).toMatch(/Chưa có/);
  });
  it('tên người', () => {
    expect(personName(person(1))).toBe('Tên 1 (SV1)');
    expect(personName({ ...person(1), studentName: null, studentCode: null })).toBe('PC01');
  });
});

describe('nhóm & sắp cặp', () => {
  const list = [pair(1, 2, 'LOW', 0.55), pair(3, 4, 'HIGH', 0.7), pair(5, 6, 'REVIEW', 0.9), pair(7, 8, 'HIGH', 0.95), pair(1, 9, 'NONE', 0.2)];
  it('sắp mức rồi độ giống', () => {
    expect(sortPairs(list).map((p) => p.a.computerId)).toEqual([7, 3, 5, 1, 1]);
  });
  it('nhóm bỏ NONE + nhóm rỗng', () => {
    const g = groupPairs(list);
    expect(g.map((x) => x.level)).toEqual(['HIGH', 'REVIEW', 'LOW']);
    expect(g[0].pairs.map((p) => p.structural)).toEqual([0.95, 0.7]);
    expect(g[2].label).toBe('Giống ở mức thường gặp');
    expect(groupPairs([pair(1, 2, 'LOW', 0.5)]).map((x) => x.level)).toEqual(['LOW']);
    const reviewed = list.map((p) => (p.level === 'REVIEW' ? { ...p, reviewStatus: 'NOT_COPIED' as const } : p));
    expect(groupPairs(reviewed, { pendingOnly: true }).map((x) => x.level)).toEqual(['HIGH', 'LOW']);
  });
  it('đếm + cập nhật cặp (a/b bất kỳ)', () => {
    expect(countByLevel(list)).toEqual({ HIGH: 2, REVIEW: 1, LOW: 1, NONE: 1 });
    expect(pairKey(5, 3)).toBe('3-5');
    const swapped = { ...pair(4, 3, 'HIGH', 0.7), reviewStatus: 'SUSPECTED' as const };
    const next = upsertPair(list, swapped);
    expect(next[1].reviewStatus).toBe('SUSPECTED');
    expect(next).toHaveLength(list.length);
  });
});

describe('màn so sánh', () => {
  const matches: SimilarityMatch[] = [
    { fileA: 'Main.java', linesA: [2, 4], fileB: 'Main.java', linesB: [5, 7] },
    { fileA: 'Main.java', linesA: [4, 5], fileB: 'Util.java', linesB: [1, 2] },
    { fileA: 'Other.java', linesA: [1, 1], fileB: 'Main.java', linesB: [9, 30] },
  ];
  it('bảng màu xoay vòng', () => {
    expect(matchColor(0)).toBe(MATCH_PALETTE[0]);
    expect(matchColor(MATCH_PALETTE.length + 1)).toBe(MATCH_PALETTE[1]);
    expect(new Set(MATCH_PALETTE.map((c) => c.edge)).size).toBe(MATCH_PALETTE.length);
  });
  it('tô dòng theo file + bên, đoạn đầu được ưu tiên, cắt theo số dòng', () => {
    expect(lineDecorations(6, matches, 'A', 'Main.java')).toEqual([null, 0, 0, 0, 1, null]);
    expect(lineDecorations(10, matches, 'B', 'Main.java')).toEqual([null, null, null, null, 0, 0, 0, null, 2, 2]);
    expect(lineDecorations(3, matches, 'B', 'Util.java')).toEqual([1, 1, null]);
    expect(lineDecorations(0, matches, 'A', 'Main.java')).toEqual([]);
  });
  it('đoạn tương ứng bên kia', () => {
    expect(counterpart(matches, 1, 'A')).toEqual({ side: 'B', file: 'Util.java', line: 1 });
    expect(counterpart(matches, 0, 'B')).toEqual({ side: 'A', file: 'Main.java', line: 2 });
    expect(counterpart(matches, 9, 'A')).toBeNull();
  });
  it('file mặc định = file nhiều đoạn trùng nhất', () => {
    expect(matchCountByFile(matches, 'B')).toEqual({ 'Main.java': 2, 'Util.java': 1 });
    expect(defaultFile([{ path: 'Util.java' }, { path: 'Main.java' }], matches, 'B')).toBe('Main.java');
    expect(defaultFile([{ path: 'X.java' }], [], 'A')).toBe('X.java');
    expect(defaultFile([], matches, 'A')).toBeNull();
  });
  it('tách dòng code', () => {
    expect(codeLines('a\r\nb\nc')).toEqual(['a', 'b', 'c']);
    expect(codeLines(null)).toEqual(['']);
  });
});
