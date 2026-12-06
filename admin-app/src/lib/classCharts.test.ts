import { describe, expect, it } from 'vitest';
import type { ClassStatsSession } from '../api/types';
import { RATE_THRESHOLD_PCT, attendanceRateBars, eventStacks, examScoreBars, niceMax, statsSummary, ticks } from './classCharts';

const s = (id: number, rate: number | null, extra: Partial<ClassStatsSession> = {}): ClassStatsSession => ({
  id,
  title: `Tuần ${id}`,
  startedAt: `2026-11-${String(id + 10).padStart(2, '0')}T07:30:00`,
  rosterTotal: 30,
  present: 25,
  late: 2,
  absent: 3,
  excused: 0,
  rate,
  exams: [],
  violations: 0,
  appBlocks: 0,
  handRaises: 0,
  studentMessages: 0,
  ...extra,
});

describe('biểu đồ tỉ lệ chuyên cần (ngưỡng 80 %)', () => {
  it('phần trăm 1 chữ số, dưới ngưỡng → vàng, null → không vẽ', () => {
    const b = attendanceRateBars([s(1, 0.9), s(2, 0.756), s(3, null)]);
    expect(RATE_THRESHOLD_PCT).toBe(80);
    expect(b.map((x) => x.value)).toEqual([90, 75.6, null]);
    expect(b.map((x) => x.tone)).toEqual(['ok', 'warn', 'muted']);
    expect(b[0].label).toBe('11/11');
    expect(b[1].title).toContain('Tuần 2');
  });
});

describe('biểu đồ điểm TB từng bài kiểm tra', () => {
  it('theo thứ tự buổi, bỏ bài lặp, tông theo điểm', () => {
    const b = examScoreBars([
      s(1, 1, { exams: [{ examId: 7, title: 'Kiểm tra 15 phút', submissions: 30, avgScore: 7.456 }] }),
      s(2, 1, {
        exams: [
          { examId: 7, title: 'Kiểm tra 15 phút', submissions: 30, avgScore: 7.456 },
          { examId: 9, title: 'Giữa kỳ – lý thuyết mạng máy tính', submissions: 0, avgScore: null },
          { examId: 10, title: 'Bài 3', submissions: 28, avgScore: 4.2 },
        ],
      }),
    ]);
    expect(b.map((x) => x.key)).toEqual(['7', '9', '10']);
    expect(b.map((x) => x.value)).toEqual([7.46, null, 4.2]);
    expect(b.map((x) => x.tone)).toEqual(['accent', 'muted', 'crit']);
    expect(b[1].label.length).toBeLessThanOrEqual(14);
  });
});

describe('cột chồng sự kiện theo buổi', () => {
  it('4 nhóm, tổng; giá trị âm / thiếu → 0', () => {
    const st = eventStacks([s(1, 1, { violations: 2, appBlocks: 5, handRaises: 7, studentMessages: 12 }), s(2, 1, { violations: -1 })]);
    expect(st[0].segments.map((x) => x.key)).toEqual(['violations', 'appBlocks', 'handRaises', 'studentMessages']);
    expect(st[0].total).toBe(26);
    expect(st[1].total).toBe(0);
  });
});

describe('trục & thẻ tổng', () => {
  it('niceMax / ticks', () => {
    expect(niceMax(0)).toBe(1);
    expect(niceMax(7)).toBe(10);
    expect(niceMax(26)).toBe(50);
    expect(niceMax(100)).toBe(100);
    expect(ticks(100)).toEqual([0, 25, 50, 75, 100]);
  });
  it('tỉ lệ TB lấy từ 18.1 nếu có, không thì trung bình các buổi', () => {
    const list = [s(1, 0.9), s(2, 0.7), s(3, null, { appBlocks: 3 })];
    expect(statsSummary(list).avgRate).toBeCloseTo(0.8, 5);
    expect(statsSummary(list).atRisk).toBeNull();
    expect(statsSummary(list).events).toBe(3);
    const att = { classId: 1, className: 'L', sessions: [], students: [], summary: { sessions: 3, students: 30, avgRate: 0.91, atRisk: 2 } };
    expect(statsSummary(list, att)).toMatchObject({ sessions: 3, avgRate: 0.91, atRisk: 2 });
  });
});
