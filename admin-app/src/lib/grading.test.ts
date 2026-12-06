import { describe, expect, it } from 'vitest';
import type { GradeRow, GradingConfig } from '../api/types';
import {
  COMPARE_MODE_LABEL,
  applyGradeEvent,
  applyOutputsAsExpected,
  cellGrade,
  draftFromConfig,
  draftToConfig,
  fmtPassed,
  fmtScore,
  fmtScoreOf,
  gradeStatusView,
  guessJavaFileName,
  isGradePending,
  lineDiff,
  moveItem,
  newTest,
  normalizeOutput,
  outputsMatch,
  parseScoreInput,
  scoreTone,
  sortGradeRows,
  splitLines,
  testStatusView,
  totalPoints,
  upsertGradeRow,
  validateOverride,
  validateSolution,
} from './grading';

const row = (computerId: number, over: Partial<GradeRow> = {}): GradeRow => ({
  computerId,
  computerName: `LAB01-PC${String(computerId).padStart(2, '0')}`,
  studentCode: `22IT${computerId}`,
  studentName: `SV ${computerId}`,
  status: 'DONE',
  score: 5,
  finalScore: 5,
  maxScore: 10,
  passed: 1,
  total: 2,
  gradedAt: null,
  overrideScore: null,
  overrideNote: null,
  overrideBy: null,
  submittedAt: null,
  ...over,
});

const cfg: GradingConfig = {
  language: 'JAVA',
  mainClass: null,
  maxScore: 10,
  timeLimitMs: 2000,
  compareMode: 'LINES',
  tests: [{ name: 'Ví dụ 1', input: '3 4\n', expected: '7\n', points: 1, hidden: false }],
};

describe('nhãn', () => {
  it('trạng thái chấm', () => {
    expect(gradeStatusView('QUEUED')).toEqual({ label: 'Đang chờ chấm', tone: 'muted' });
    expect(gradeStatusView('RUNNING').label).toBe('Đang chấm');
    expect(gradeStatusView('DONE')).toEqual({ label: 'Đã chấm', tone: 'ok' });
    expect(gradeStatusView('COMPILE_ERROR')).toEqual({ label: 'Lỗi biên dịch', tone: 'crit' });
    expect(gradeStatusView('NO_SOURCE').label).toBe('Không có mã nguồn');
    expect(gradeStatusView('ERROR').label).toBe('Lỗi hệ thống');
    expect(gradeStatusView(null).label).toBe('Chưa chấm');
    expect(isGradePending('QUEUED') && isGradePending('RUNNING') && !isGradePending('DONE')).toBe(true);
  });
  it('trạng thái test + kiểu so sánh', () => {
    expect(testStatusView('PASSED')).toEqual({ label: 'Đạt', tone: 'ok' });
    expect(testStatusView('WRONG_ANSWER').label).toBe('Sai kết quả');
    expect(testStatusView('TIME_LIMIT').label).toBe('Quá thời gian');
    expect(testStatusView('XYZ')).toEqual({ label: 'XYZ', tone: 'muted' });
    expect(COMPARE_MODE_LABEL.LINES).toBe('Theo dòng');
  });
});

describe('điểm', () => {
  it('định dạng', () => {
    expect(fmtScore(7.35)).toBe('7,35');
    expect(fmtScore(8)).toBe('8');
    expect(fmtScore(7.5)).toBe('7,5');
    expect(fmtScore(3.3333)).toBe('3,33');
    expect(fmtScore(null)).toBe('—');
    expect(fmtScoreOf(7.5, 10)).toBe('7,5/10');
    expect(fmtScoreOf(null, 10)).toBe('—');
    expect(fmtPassed(3, 5)).toBe('3/5');
    expect(fmtPassed(null, 5)).toBe('—');
  });
  it('tông màu', () => {
    expect(scoreTone(10, 10)).toBe('ok');
    expect(scoreTone(6, 10)).toBe('info');
    expect(scoreTone(2, 10)).toBe('warn');
    expect(scoreTone(0, 10)).toBe('crit');
    expect(scoreTone(null, 10)).toBe('muted');
  });
  it('nhập điểm tay', () => {
    expect(parseScoreInput('8,5')).toBe(8.5);
    expect(parseScoreInput(' 9 ')).toBe(9);
    expect(parseScoreInput('')).toBeNull();
    expect(parseScoreInput('abc')).toBeNaN();
    expect(validateOverride('8,5', '', 10)).toBeNull();
    expect(validateOverride('11', '', 10)).toBe('Điểm tối đa là 10.');
    expect(validateOverride('-1', '', 10)).toMatch(/số|âm/);
    expect(validateOverride('', '', 10)).toMatch(/Nhập điểm/);
    expect(validateOverride('5', 'x'.repeat(501), 10)).toMatch(/500/);
  });
});

describe('hàng bảng chấm', () => {
  it('áp sự kiện grading, giữ điểm sửa tay', () => {
    const r = row(1, { overrideScore: 9, finalScore: 9 });
    const n = applyGradeEvent(r, { workspaceId: 1, computerId: 1, status: 'DONE', score: 6, passed: 3, total: 4 });
    expect(n).toMatchObject({ status: 'DONE', score: 6, passed: 3, total: 4, finalScore: 9 });
    expect(applyGradeEvent(row(1), { workspaceId: 1, computerId: 1, status: 'QUEUED' })).toMatchObject({ status: 'QUEUED', score: 5, finalScore: 5 });
    expect(applyGradeEvent(r, { workspaceId: 1, computerId: 2, status: 'DONE', score: 1 })).toBe(r);
  });
  it('upsert + sắp theo tên máy', () => {
    const rows = sortGradeRows([row(10), row(2)]);
    expect(rows.map((r) => r.computerId)).toEqual([2, 10]);
    expect(upsertGradeRow(rows, row(2, { score: 9 }))[0].score).toBe(9);
    expect(upsertGradeRow(rows, row(5)).map((r) => r.computerId)).toEqual([2, 5, 10]);
  });
  it('ô Điểm ưu tiên bảng chấm', () => {
    expect(cellGrade(row(1, { finalScore: 7 }), { status: 'QUEUED', score: null, finalScore: null, maxScore: 10, passed: null, total: null })?.finalScore).toBe(7);
    expect(cellGrade(undefined, null)).toBeNull();
  });
});

describe('so sánh đầu ra', () => {
  it('chuẩn hóa theo kiểu', () => {
    expect(normalizeOutput('7  \r\n\r\n', 'LINES')).toBe('7');
    expect(normalizeOutput('a  b\n c\n', 'TOKENS')).toBe('a b c');
    expect(normalizeOutput('7\r\n', 'EXACT')).toBe('7\n');
    expect(outputsMatch('7\n', '7   \n\n', 'LINES')).toBe(true);
    expect(outputsMatch('7\n', '7 \n', 'EXACT')).toBe(false);
  });
  it('splitLines bỏ dòng trống cuối do \\n', () => {
    expect(splitLines('a\nb\n')).toEqual(['a', 'b']);
    expect(splitLines('')).toEqual([]);
    expect(splitLines(null)).toEqual([]);
  });
  it('lineDiff tô dòng khác theo vị trí', () => {
    const d = lineDiff('1\n2\n3\n', '1\n5\n3\n4\n');
    expect(d.expected.map((l) => l.diff)).toEqual([false, true, false]);
    expect(d.actual.map((l) => l.diff)).toEqual([false, true, false, true]);
    expect(d.same).toBe(false);
    expect(lineDiff('a  \n', 'a\n').same).toBe(true);
    expect(lineDiff('a  \n', 'a\n', 'EXACT').same).toBe(false);
    expect(lineDiff('a   b\n', ' a b\n', 'TOKENS').same).toBe(true);
    expect(lineDiff('x\n', '').actual).toEqual([]);
    expect(lineDiff('x\n', '').expected[0]).toEqual({ n: 1, text: 'x', diff: true });
  });
});

describe('cấu hình chấm', () => {
  it('bản nháp ↔ cấu hình', () => {
    const d = draftFromConfig(cfg);
    expect(d.maxScore).toBe('10');
    expect(d.tests[0]).toMatchObject({ name: 'Ví dụ 1', points: '1', expected: '7\n' });
    const r = draftToConfig(d);
    expect(r.errors).toEqual([]);
    expect(r.config).toEqual(cfg);
    const empty = draftFromConfig(null);
    expect(empty.tests).toHaveLength(1);
    expect(empty.timeLimitMs).toBe('2000');
  });
  it('kiểm tra giới hạn như Server', () => {
    const d = draftFromConfig(cfg);
    const bad = draftToConfig({ ...d, maxScore: '0', timeLimitMs: '200', mainClass: '1abc', tests: [{ ...d.tests[0], name: ' ', points: '0' }] });
    expect(bad.config).toBeNull();
    expect(bad.errors.join('\n')).toMatch(/Điểm tối đa phải từ 1 đến 100/);
    expect(bad.errors.join('\n')).toMatch(/500 đến 10000 ms/);
    expect(bad.errors.join('\n')).toMatch(/Lớp main không hợp lệ/);
    expect(bad.errors.join('\n')).toMatch(/Test 1: chưa có tên/);
    expect(bad.errors.join('\n')).toMatch(/Test 1: điểm phải là số nguyên/);
    expect(draftToConfig({ ...d, tests: [] }).errors).toContain('Cần ít nhất 1 test.');
    expect(draftToConfig({ ...d, tests: Array.from({ length: 51 }, (_, i) => newTest(i)) }).errors).toContain('Tối đa 50 test.');
    expect(draftToConfig({ ...d, tests: [{ ...d.tests[0], input: 'x'.repeat(64 * 1024 + 1) }] }).errors[0]).toMatch(/64 KB/);
    expect(draftToConfig({ ...d, tests: [{ ...d.tests[0], name: 'n'.repeat(61) }] }).errors[0]).toMatch(/60/);
    expect(draftToConfig({ ...d, mainClass: ' bai1.Main ' }).config?.mainClass).toBe('bai1.Main');
    expect(draftToConfig({ ...d, maxScore: '7,5' }).config?.maxScore).toBe(7.5);
  });
  it('sắp xếp + tổng điểm', () => {
    expect(moveItem([1, 2, 3], 0, 1)).toEqual([2, 1, 3]);
    expect(moveItem([1, 2, 3], 0, -1)).toEqual([1, 2, 3]);
    expect(totalPoints([{ points: '2' }, { points: 'x' }, { points: '3' }])).toBe(5);
  });
  it('dùng đầu ra lời giải mẫu làm kết quả mong đợi', () => {
    const tests = [newTest(0), newTest(1), newTest(2)];
    const outs = [
      { name: 'a', status: 'OK', actual: '7\n', timeMs: 10, stderr: null },
      { name: 'b', status: 'RUNTIME_ERROR', actual: '', timeMs: 10, stderr: 'boom' },
      { name: 'c', status: 'WRONG_ANSWER', actual: '9\n', timeMs: 10, stderr: null },
    ];
    const all = applyOutputsAsExpected(tests, outs);
    expect(all.map((t) => t.expected)).toEqual(['7\n', '', '9\n']);
    const one = applyOutputsAsExpected(tests, outs, 2);
    expect(one.map((t) => t.expected)).toEqual(['', '', '9\n']);
  });
});

describe('lời giải mẫu', () => {
  it('đoán tên file', () => {
    expect(guessJavaFileName('import x;\npublic final class Bai1 { }')).toBe('Bai1.java');
    expect(guessJavaFileName('class A {}')).toBe('Main.java');
  });
  it('kiểm tra', () => {
    expect(validateSolution({ code: '  ' })).toMatch(/Dán code/);
    expect(validateSolution({ code: 'class A{}' })).toBeNull();
    expect(validateSolution({ files: [{ path: 'a.txt', content: '' }] })).toMatch(/\.java/);
    expect(validateSolution({ files: Array.from({ length: 21 }, (_, i) => ({ path: `A${i}.java`, content: '' })) })).toMatch(/20/);
    expect(validateSolution({ files: [{ path: 'A.java', content: 'x'.repeat(200 * 1024 + 1) }] })).toMatch(/200 KB/);
  });
});
