// v1.16 – Chấm tự động bài tập Java (docs/03 Mục 20, docs/06 Mục 14).
// Hàm thuần: nhãn / màu trạng thái, định dạng điểm, so sánh dòng (tô dòng khác nhau), kiểm tra cấu hình chấm
// (giống giới hạn của Server), điền kết quả mong đợi từ lời giải mẫu – có test ở grading.test.ts.
import type {
  GradeRow,
  GradeStatus,
  GradingCompareMode,
  GradingConfig,
  GradingEvent,
  RunSolutionOutput,
  SolutionFile,
  TestRunStatus,
  WorkspaceRowGrade,
} from '../api/types';
import type { Tone } from '../components/ui';

// ---------------- Giới hạn (giống Server – contract Mục 2, 20.3) ----------------
export const GRADING_LIMITS = {
  maxScoreMin: 1,
  maxScoreMax: 100,
  timeMin: 500,
  timeMax: 10_000,
  testsMin: 1,
  testsMax: 50,
  nameMax: 60,
  ioMaxBytes: 64 * 1024,
  pointsMin: 1,
  pointsMax: 100,
  mainClassMax: 200,
  solutionFilesMax: 20,
  solutionMaxBytes: 200 * 1024,
  overrideNoteMax: 500,
} as const;

// ---------------- Nhãn ----------------
export const COMPARE_MODE_LABEL: Record<GradingCompareMode, string> = {
  LINES: 'Theo dòng',
  TOKENS: 'Theo từ',
  EXACT: 'Chính xác tuyệt đối',
};
export const COMPARE_MODE_HINT: Record<GradingCompareMode, string> = {
  LINES: 'So từng dòng, bỏ khoảng trắng cuối mỗi dòng và các dòng trống ở cuối (khuyên dùng).',
  TOKENS: 'Chỉ so các từ cách nhau bởi khoảng trắng – không quan tâm xuống dòng hay số dấu cách.',
  EXACT: 'Đầu ra phải giống hệt từng ký tự (chỉ chuẩn hóa \\r\\n thành \\n).',
};

export const GRADE_STATUS_LABEL: Record<GradeStatus, string> = {
  QUEUED: 'Đang chờ chấm',
  RUNNING: 'Đang chấm',
  DONE: 'Đã chấm',
  COMPILE_ERROR: 'Lỗi biên dịch',
  NO_SOURCE: 'Không có mã nguồn',
  ERROR: 'Lỗi hệ thống',
};
export const GRADE_STATUS_TONE: Record<GradeStatus, Tone> = {
  QUEUED: 'muted',
  RUNNING: 'info',
  DONE: 'ok',
  COMPILE_ERROR: 'crit',
  NO_SOURCE: 'warn',
  ERROR: 'crit',
};
/** status null = bài nộp chưa được chấm (chưa cấu hình / chưa xếp hàng). */
export function gradeStatusView(status: GradeStatus | null | undefined): { label: string; tone: Tone } {
  if (!status) return { label: 'Chưa chấm', tone: 'muted' };
  return { label: GRADE_STATUS_LABEL[status] ?? status, tone: GRADE_STATUS_TONE[status] ?? 'muted' };
}
export const isGradePending = (s: GradeStatus | null | undefined) => s === 'QUEUED' || s === 'RUNNING';

export const TEST_STATUS_LABEL: Record<TestRunStatus, string> = {
  PASSED: 'Đạt',
  WRONG_ANSWER: 'Sai kết quả',
  TIME_LIMIT: 'Quá thời gian',
  RUNTIME_ERROR: 'Lỗi khi chạy',
  OUTPUT_LIMIT: 'Đầu ra quá lớn',
  OK: 'Đã chạy',
};
const TEST_STATUS_TONE: Record<TestRunStatus, Tone> = {
  PASSED: 'ok',
  WRONG_ANSWER: 'crit',
  TIME_LIMIT: 'warn',
  RUNTIME_ERROR: 'crit',
  OUTPUT_LIMIT: 'warn',
  OK: 'info',
};
export function testStatusView(status: string | null | undefined): { label: string; tone: Tone } {
  if (!status) return { label: '—', tone: 'muted' };
  const k = status as TestRunStatus;
  return { label: TEST_STATUS_LABEL[k] ?? status, tone: TEST_STATUS_TONE[k] ?? 'muted' };
}

// ---------------- Điểm ----------------
/** 7.35 → "7,35"; 8 → "8"; 7.5 → "7,5"; null → "—". */
export function fmtScore(n: number | null | undefined): string {
  if (n == null || !Number.isFinite(n)) return '—';
  const r = Math.round(n * 100) / 100;
  return String(r).replace('.', ',');
}
/** "7,5/10" (thiếu thang điểm → chỉ điểm). */
export function fmtScoreOf(score: number | null | undefined, max: number | null | undefined): string {
  if (score == null) return '—';
  return max != null ? `${fmtScore(score)}/${fmtScore(max)}` : fmtScore(score);
}
/** "3/5" test đạt; thiếu → "—". */
export const fmtPassed = (passed: number | null | undefined, total: number | null | undefined) =>
  passed != null && total != null ? `${passed}/${total}` : '—';
/** Tông màu điểm: tối đa → ok, ≥ 50 % → info… (null → muted). */
export function scoreTone(score: number | null | undefined, max: number | null | undefined): Tone {
  if (score == null || max == null || max <= 0) return 'muted';
  const f = score / max;
  return f >= 0.999 ? 'ok' : f >= 0.5 ? 'info' : f > 0 ? 'warn' : 'crit';
}
/** "8,5" / "8.5" → 8.5; rỗng → null; không phải số → NaN. */
export function parseScoreInput(s: string): number | null {
  const t = s.trim().replace(',', '.');
  if (!t) return null;
  return /^\d+(\.\d+)?$/.test(t) ? Number(t) : NaN;
}
/** Kiểm tra form sửa điểm tay (0 ≤ score ≤ maxScore, ghi chú ≤ 500). */
export function validateOverride(scoreText: string, note: string, maxScore: number | null | undefined): string | null {
  const v = parseScoreInput(scoreText);
  if (v == null) return 'Nhập điểm (hoặc bấm “Bỏ sửa tay”).';
  if (Number.isNaN(v)) return 'Điểm phải là số, ví dụ 8,5.';
  if (v < 0) return 'Điểm không được âm.';
  if (maxScore != null && v > maxScore) return `Điểm tối đa là ${fmtScore(maxScore)}.`;
  if (note.length > GRADING_LIMITS.overrideNoteMax) return `Ghi chú tối đa ${GRADING_LIMITS.overrideNoteMax} ký tự.`;
  return null;
}

/** Áp sự kiện topic grading lên 1 hàng bảng chấm (điểm cuối giữ sửa tay nếu có). */
export function applyGradeEvent(row: GradeRow, ev: GradingEvent): GradeRow {
  if (ev.computerId !== row.computerId || !ev.status) return row;
  const score = ev.score !== undefined ? ev.score : row.score;
  return {
    ...row,
    status: ev.status,
    score,
    passed: ev.passed !== undefined ? ev.passed : row.passed,
    total: ev.total !== undefined ? ev.total : row.total,
    finalScore: row.overrideScore ?? score,
  };
}
export function upsertGradeRow(rows: readonly GradeRow[], row: GradeRow): GradeRow[] {
  const i = rows.findIndex((r) => r.computerId === row.computerId);
  if (i < 0) return [...rows, row].sort(byComputer);
  const next = rows.slice();
  next[i] = { ...rows[i], ...row };
  return next;
}
const byComputer = (a: GradeRow, b: GradeRow) => a.computerName.localeCompare(b.computerName, 'vi', { numeric: true });
export const sortGradeRows = (rows: readonly GradeRow[]) => [...rows].sort(byComputer);

/** Ô "Điểm" ở bảng Từng máy: ưu tiên hàng bảng chấm (realtime), rồi `grade` của 15.3. */
export function cellGrade(fromGrades: GradeRow | undefined, fromRow: WorkspaceRowGrade | null | undefined): WorkspaceRowGrade | null {
  if (fromGrades) {
    const { status, score, finalScore, maxScore, passed, total } = fromGrades;
    return { status, score, finalScore, maxScore, passed, total };
  }
  return fromRow ?? null;
}

// ---------------- So sánh đầu ra / tô dòng khác ----------------
export const normalizeNewlines = (s: string) => s.replace(/\r\n?/g, '\n');

/** Chuẩn hóa như máy chấm: LINES bỏ khoảng trắng cuối dòng + dòng trống cuối; TOKENS = các từ; EXACT chỉ chuẩn \r\n. */
export function normalizeOutput(s: string | null | undefined, mode: GradingCompareMode): string {
  const t = normalizeNewlines(s ?? '');
  if (mode === 'EXACT') return t;
  if (mode === 'TOKENS') return t.split(/\s+/).filter(Boolean).join(' ');
  const lines = t.split('\n').map((l) => l.replace(/\s+$/, ''));
  while (lines.length && lines[lines.length - 1] === '') lines.pop();
  return lines.join('\n');
}
export const outputsMatch = (expected: string | null | undefined, actual: string | null | undefined, mode: GradingCompareMode) =>
  normalizeOutput(expected, mode) === normalizeOutput(actual, mode);

export interface DiffLine {
  /** Số dòng 1-based. */
  n: number;
  text: string;
  /** true = khác dòng cùng vị trí ở bên kia (hoặc bên kia không có dòng này). */
  diff: boolean;
}
/** Chia văn bản thành dòng (bỏ 1 dòng trống cuối do "\n" kết thúc). */
export function splitLines(s: string | null | undefined): string[] {
  const t = normalizeNewlines(s ?? '');
  if (!t) return [];
  const lines = t.split('\n');
  if (lines[lines.length - 1] === '') lines.pop();
  return lines;
}
/**
 * So từng dòng theo vị trí (đầu ra chương trình: dòng thứ N mong đợi ↔ dòng thứ N thực tế).
 * `mode` LINES/TOKENS bỏ khoảng trắng cuối dòng khi so; EXACT so nguyên. Dòng thiếu ở bên kia = khác.
 */
export function lineDiff(
  expected: string | null | undefined,
  actual: string | null | undefined,
  mode: GradingCompareMode = 'LINES',
): { expected: DiffLine[]; actual: DiffLine[]; same: boolean } {
  const e = splitLines(expected);
  const a = splitLines(actual);
  if (mode !== 'EXACT') {
    while (e.length && !e[e.length - 1].trim()) e.pop();
    while (a.length && !a[a.length - 1].trim()) a.pop();
  }
  const norm = (l: string) => (mode === 'EXACT' ? l : mode === 'TOKENS' ? l.trim().split(/\s+/).join(' ') : l.replace(/\s+$/, ''));
  const differs = (i: number) => i >= e.length || i >= a.length || norm(e[i]) !== norm(a[i]);
  const ex = e.map((text, i) => ({ n: i + 1, text, diff: differs(i) }));
  const ac = a.map((text, i) => ({ n: i + 1, text, diff: differs(i) }));
  return { expected: ex, actual: ac, same: !ex.some((l) => l.diff) && !ac.some((l) => l.diff) };
}

// ---------------- Cấu hình chấm: bản nháp form ↔ cấu hình ----------------
export interface TestDraft {
  /** Khóa ổn định cho React (không gửi lên Server). */
  key: string;
  name: string;
  input: string;
  expected: string;
  points: string;
  hidden: boolean;
}
export interface GradingDraft {
  mainClass: string;
  maxScore: string;
  timeLimitMs: string;
  compareMode: GradingCompareMode;
  tests: TestDraft[];
}

let keySeq = 0;
export const newTestKey = () => `t${Date.now().toString(36)}-${++keySeq}`;

export function newTest(index: number): TestDraft {
  return { key: newTestKey(), name: `Ví dụ ${index + 1}`, input: '', expected: '', points: '1', hidden: false };
}
export const DEFAULT_GRADING: Omit<GradingConfig, 'tests'> = { language: 'JAVA', mainClass: null, maxScore: 10, timeLimitMs: 2000, compareMode: 'LINES' };

export function draftFromConfig(c: GradingConfig | null | undefined): GradingDraft {
  if (!c) {
    return { mainClass: '', maxScore: String(DEFAULT_GRADING.maxScore), timeLimitMs: String(DEFAULT_GRADING.timeLimitMs), compareMode: 'LINES', tests: [newTest(0)] };
  }
  return {
    mainClass: c.mainClass ?? '',
    maxScore: String(c.maxScore),
    timeLimitMs: String(c.timeLimitMs),
    compareMode: c.compareMode ?? 'LINES',
    tests: (c.tests ?? []).map((t) => ({ key: newTestKey(), name: t.name, input: t.input ?? '', expected: t.expected ?? '', points: String(t.points), hidden: !!t.hidden })),
  };
}

export const utf8Bytes = (s: string) => new TextEncoder().encode(s).length;
const num = (s: string) => {
  const t = s.trim().replace(',', '.');
  return t && /^-?\d+(\.\d+)?$/.test(t) ? Number(t) : NaN;
};
const JAVA_FQN = /^[A-Za-z_$][\w$]*(\.[A-Za-z_$][\w$]*)*$/;

/** Kiểm tra bản nháp theo giới hạn của Server; trả `config` khi hợp lệ, `errors` (tiếng Việt) khi sai. */
export function draftToConfig(d: GradingDraft): { config: GradingConfig | null; errors: string[] } {
  const L = GRADING_LIMITS;
  const errors: string[] = [];
  const maxScore = num(d.maxScore);
  if (!Number.isFinite(maxScore) || maxScore < L.maxScoreMin || maxScore > L.maxScoreMax) errors.push(`Điểm tối đa phải từ ${L.maxScoreMin} đến ${L.maxScoreMax}.`);
  const timeLimitMs = num(d.timeLimitMs);
  if (!Number.isInteger(timeLimitMs) || timeLimitMs < L.timeMin || timeLimitMs > L.timeMax)
    errors.push(`Giới hạn thời gian mỗi test phải là số nguyên từ ${L.timeMin} đến ${L.timeMax} ms.`);
  const mainClass = d.mainClass.trim();
  if (mainClass && (mainClass.length > L.mainClassMax || !JAVA_FQN.test(mainClass)))
    errors.push('Lớp main không hợp lệ – nhập tên lớp Java (vd. Main hoặc bai1.Main) hoặc để trống để tự tìm.');
  if (d.tests.length < L.testsMin) errors.push('Cần ít nhất 1 test.');
  if (d.tests.length > L.testsMax) errors.push(`Tối đa ${L.testsMax} test.`);
  d.tests.forEach((t, i) => {
    const label = `Test ${i + 1}`;
    const name = t.name.trim();
    if (!name) errors.push(`${label}: chưa có tên.`);
    else if (name.length > L.nameMax) errors.push(`${label}: tên tối đa ${L.nameMax} ký tự.`);
    const p = num(t.points);
    if (!Number.isInteger(p) || p < L.pointsMin || p > L.pointsMax) errors.push(`${label}: điểm phải là số nguyên từ ${L.pointsMin} đến ${L.pointsMax}.`);
    if (utf8Bytes(t.input) > L.ioMaxBytes) errors.push(`${label}: dữ liệu vào vượt 64 KB.`);
    if (utf8Bytes(t.expected) > L.ioMaxBytes) errors.push(`${label}: kết quả mong đợi vượt 64 KB.`);
  });
  if (errors.length) return { config: null, errors };
  return {
    config: {
      language: 'JAVA',
      mainClass: mainClass || null,
      maxScore,
      timeLimitMs,
      compareMode: d.compareMode,
      tests: d.tests.map((t) => ({ name: t.name.trim(), input: t.input, expected: t.expected, points: num(t.points), hidden: t.hidden })),
    },
    errors,
  };
}

/** Đổi chỗ test i với test i+dir (−1 lên / +1 xuống); ra ngoài biên → giữ nguyên. */
export function moveItem<T>(list: readonly T[], i: number, dir: -1 | 1): T[] {
  const j = i + dir;
  if (i < 0 || i >= list.length || j < 0 || j >= list.length) return [...list];
  const next = [...list];
  [next[i], next[j]] = [next[j], next[i]];
  return next;
}

/** Tổng điểm các test (bỏ qua ô không phải số). */
export const totalPoints = (tests: readonly Pick<TestDraft, 'points'>[]) => tests.reduce((s, t) => s + (Number.isFinite(num(t.points)) ? num(t.points) : 0), 0);

/**
 * Điền "kết quả mong đợi" từ đầu ra lời giải mẫu: `index` = 1 test, bỏ trống = mọi test có đầu ra
 * (bỏ qua test bị lỗi chạy / quá giờ / quá đầu ra). Ghép theo vị trí (Server chạy đúng thứ tự tests[]).
 */
export function applyOutputsAsExpected(tests: readonly TestDraft[], outputs: readonly (RunSolutionOutput | null | undefined)[], index?: number): TestDraft[] {
  return tests.map((t, i) => {
    if (index != null && i !== index) return t;
    const o = outputs[i];
    if (!o || !usableOutput(o)) return t;
    return { ...t, expected: o.actual ?? '' };
  });
}
/** Đầu ra dùng được làm kết quả mong đợi: chạy xong bình thường. */
export const usableOutput = (o: Pick<RunSolutionOutput, 'status' | 'actual'>) =>
  o.actual != null && (o.status === 'OK' || o.status === 'PASSED' || o.status === 'WRONG_ANSWER');

// ---------------- Lời giải mẫu ----------------
/** Tên lớp public trong code dán vào → tên file gợi ý (vd. "Main.java"). */
export function guessJavaFileName(code: string): string {
  const m = /public\s+(?:final\s+|abstract\s+)*(?:class|interface|enum|record)\s+([A-Za-z_$][\w$]*)/.exec(code);
  return `${m ? m[1] : 'Main'}.java`;
}
/** Kiểm tra lời giải mẫu: dán code (1 file) hoặc 1–20 file .java, tổng ≤ 200 KB. */
export function validateSolution(input: { code?: string; files?: readonly SolutionFile[] }): string | null {
  const L = GRADING_LIMITS;
  if (input.files && input.files.length) {
    if (input.files.length > L.solutionFilesMax) return `Tối đa ${L.solutionFilesMax} file .java.`;
    if (input.files.some((f) => !/\.java$/i.test(f.path))) return 'Chỉ chọn file .java.';
    const total = input.files.reduce((s, f) => s + utf8Bytes(f.content), 0);
    if (total > L.solutionMaxBytes) return 'Tổng dung lượng lời giải vượt 200 KB.';
    return null;
  }
  const code = input.code ?? '';
  if (!code.trim()) return 'Dán code lời giải mẫu hoặc chọn file .java.';
  if (utf8Bytes(code) > L.solutionMaxBytes) return 'Code lời giải vượt 200 KB.';
  return null;
}
