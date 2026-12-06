// v1.17 – Ma trận đề (21.8 / 21.9) + mã đề theo chỗ ngồi (contract §3.2, docs/06 Mục 15).
// Công thức tô màu mã đề GIỐNG HỆT Server (ExamShuffler / gán mã đề lúc bắt đầu) để sơ đồ dự kiến khớp sơ đồ thật.
import type { BankTopic, Difficulty, MatrixRow } from '../api/types';
import { DIFFICULTY_LABEL } from './questionBank';
import { MAX_POINTS, MAX_QUESTIONS, MIN_POINTS } from './examValidator';

export const MAX_MATRIX_ROWS = 20;
export const MAX_ROW_COUNT = 100;
export const MIN_VARIANT_COUNT = 2;
export const MAX_VARIANT_COUNT = 8;
export const FIRST_VARIANT_CODE = 101;
/** Mức chênh điểm TB giữa các mã đề coi là "chưa tương đương". */
export const VARIANT_GAP_WARN = 1.5;

export interface MatrixDraftRow {
  key: number;
  topic: string;
  /** null = mọi độ khó. */
  difficulty: Difficulty | null;
  count: string;
  /** Rỗng = giữ điểm từng câu. */
  points: string;
}

const normTopic = (t: string) => t.trim().toLowerCase();

/** "Mạng máy tính · Dễ" / "Mạng máy tính · Mọi độ khó". */
export function matrixRowName(r: Pick<MatrixRow, 'topic' | 'difficulty'>): string {
  return `${r.topic.trim()} · ${r.difficulty ? DIFFICULTY_LABEL[r.difficulty] : 'Mọi độ khó'}`;
}

const parseNum = (s: string): number | null => {
  const t = s.trim().replace(',', '.');
  if (!t) return null;
  return /^\d+(\.\d+)?$/.test(t) ? Number(t) : NaN;
};

export interface MatrixValidation {
  /** Lỗi từng dòng (cùng thứ tự `rows`), null = hợp lệ. */
  rowErrors: (string | null)[];
  /** Lỗi chung (số dòng, tổng số câu). */
  errors: string[];
  ok: boolean;
  /** Thân gửi Server (chỉ khi ok). */
  matrix: MatrixRow[];
  totalQuestions: number;
}

/** Quy tắc ma trận – cùng Server (contract §6): 1–20 dòng, count 1–100, Σcount ≤ 100, points 0,25–100, không chồng phạm vi. */
export function validateMatrix(rows: MatrixDraftRow[]): MatrixValidation {
  const errors: string[] = [];
  const rowErrors: (string | null)[] = rows.map(() => null);
  if (!rows.length) errors.push('Ma trận đề chưa có dòng nào.');
  if (rows.length > MAX_MATRIX_ROWS) errors.push(`Ma trận tối đa ${MAX_MATRIX_ROWS} dòng.`);
  const matrix: MatrixRow[] = [];
  let total = 0;
  rows.forEach((r, i) => {
    const set = (m: string) => {
      if (!rowErrors[i]) rowErrors[i] = m;
    };
    const topic = r.topic.trim();
    if (!topic) set('Chưa chọn chủ đề.');
    else if (topic.length > 100) set('Chủ đề dài quá 100 ký tự.');
    const count = parseNum(r.count);
    if (count == null || !Number.isInteger(count) || count < 1 || count > MAX_ROW_COUNT) set(`Số câu phải là số nguyên 1–${MAX_ROW_COUNT}.`);
    else total += count;
    const pts = parseNum(r.points);
    if (pts != null && (!Number.isFinite(pts) || pts < MIN_POINTS || pts > MAX_POINTS)) set(`Điểm/câu phải từ 0,25 đến ${MAX_POINTS}.`);
    // Chồng phạm vi với dòng trước: cùng chủ đề và (một bên "mọi độ khó" hoặc cùng độ khó)
    if (topic) {
      for (let j = 0; j < i; j++) {
        const o = rows[j];
        if (normTopic(o.topic) !== normTopic(topic)) continue;
        if (o.difficulty == null || r.difficulty == null || o.difficulty === r.difficulty) {
          set(`Dòng ${i + 1} trùng phạm vi với dòng ${j + 1}`);
          break;
        }
      }
    }
    const row: MatrixRow = { topic, difficulty: r.difficulty, count: count ?? 0 };
    if (pts != null && Number.isFinite(pts)) row.points = pts;
    matrix.push(row);
  });
  if (total > MAX_QUESTIONS) errors.push(`Tổng số câu mỗi máy là ${total}, tối đa ${MAX_QUESTIONS}.`);
  const ok = !errors.length && rowErrors.every((e) => e == null);
  return { rowErrors, errors, ok, matrix: ok ? matrix : [], totalQuestions: total };
}

/** Số câu kho có cho 1 dòng, ước tính từ thống kê chủ đề (21.2) – 21.9 là con số chính thức. */
export function localAvailable(topics: BankTopic[], topic: string, difficulty: Difficulty | null): number {
  const t = topics.find((x) => normTopic(x.topic) === normTopic(topic));
  if (!t) return 0;
  if (difficulty == null) return t.total;
  return difficulty === 'EASY' ? t.easy : difficulty === 'MEDIUM' ? t.medium : t.hard;
}

/** Tổng điểm mỗi máy nếu mọi dòng có Điểm/câu; null = phụ thuộc điểm từng câu (lấy từ 21.9). */
export function matrixPoints(rows: MatrixDraftRow[]): number | null {
  let sum = 0;
  for (const r of rows) {
    const c = parseNum(r.count);
    const p = parseNum(r.points);
    if (c == null || !Number.isFinite(c)) continue;
    if (p == null || !Number.isFinite(p)) return null;
    sum += c * p;
  }
  return Math.round(sum * 100) / 100;
}

/** "Thêm nhanh theo chủ đề": 1 dòng cho mỗi độ khó kho có câu (Dễ / TB / Khó). */
export function quickRows(t: BankTopic, nextKey: () => number): MatrixDraftRow[] {
  const out: MatrixDraftRow[] = [];
  for (const [d, n] of [
    ['EASY', t.easy],
    ['MEDIUM', t.medium],
    ['HARD', t.hard],
  ] as const) {
    if (n > 0) out.push({ key: nextKey(), topic: t.topic, difficulty: d, count: '1', points: '' });
  }
  return out;
}

// ---------------- Mã đề theo chỗ ngồi ----------------

export const variantCode = (k: number) => FIRST_VARIANT_CODE + k;
export const variantCodes = (count: number) => Array.from({ length: count }, (_, k) => variantCode(k));
export const variantLabel = (code: number) => `Mã đề ${code}`;

/** Chỉ số mã đề (0-based) của chỗ (r, c) – K = 2: bàn cờ; K ≥ 3: (c + 2r) mod K. */
export function seatVariantIndex(row: number, col: number, count: number): number {
  if (count === 2) return (row + col) % 2;
  return (col + 2 * row) % count;
}

export interface SeatedComputer {
  id: number;
  seatRow?: number | null;
  seatCol?: number | null;
}

/**
 * Phân bổ mã đề dự kiến cho mọi máy của phòng (giống Server lúc bắt đầu):
 * có chỗ → công thức; chưa xếp chỗ → lần lượt (theo computerId) mã đề đang ít máy nhất (hòa → mã nhỏ hơn).
 */
export function assignVariants(computers: SeatedComputer[], count: number): Map<number, number> {
  const out = new Map<number, number>();
  const used = new Array<number>(count).fill(0);
  const unseated: number[] = [];
  for (const c of computers) {
    if (c.seatRow != null && c.seatCol != null) {
      const k = seatVariantIndex(c.seatRow, c.seatCol, count);
      used[k]++;
      out.set(c.id, variantCode(k));
    } else unseated.push(c.id);
  }
  for (const id of unseated.sort((a, b) => a - b)) {
    let best = 0;
    for (let k = 1; k < count; k++) if (used[k] < used[best]) best = k;
    used[best]++;
    out.set(id, variantCode(best));
  }
  return out;
}

/** Bảng 8 màu (cố định theo mã đề, dễ phân biệt trên nền tối / sáng). */
export const VARIANT_COLORS = ['#3b82f6', '#f59e0b', '#10b981', '#ec4899', '#8b5cf6', '#06b6d4', '#ef4444', '#84cc16'] as const;
export const variantColor = (code: number) => VARIANT_COLORS[(((code - FIRST_VARIANT_CODE) % VARIANT_COLORS.length) + VARIANT_COLORS.length) % VARIANT_COLORS.length];

/** Gom máy theo mã đề (mọi mã 101…, kể cả mã chưa có máy). */
export function groupByVariant<T extends { variantCode: number }>(items: T[], count: number): { code: number; items: T[] }[] {
  const codes = new Set([...variantCodes(count), ...items.map((x) => x.variantCode)]);
  return [...codes].sort((a, b) => a - b).map((code) => ({ code, items: items.filter((x) => x.variantCode === code) }));
}

/** Chênh điểm TB lớn nhất giữa các mã đề (có bài nộp) – null nếu < 2 mã. */
export function variantGap(byVariant: { submissions: number; avgScore: number }[]): number | null {
  const v = byVariant.filter((x) => x.submissions > 0);
  if (v.length < 2) return null;
  const avgs = v.map((x) => x.avgScore);
  return Math.round((Math.max(...avgs) - Math.min(...avgs)) * 100) / 100;
}

export const variantGapWarn = (gap: number | null) => gap != null && gap >= VARIANT_GAP_WARN;

/** Cách phát đề của 1 ca từ exam_data (Server cũ / đề JSON thường → LEGACY). */
export function examModeOf(d: { variants?: unknown; sections?: unknown } | null | undefined): 'LEGACY' | 'PER_MACHINE' | 'VARIANTS' {
  if (!d) return 'LEGACY';
  if (d.variants) return 'VARIANTS';
  if (Array.isArray(d.sections) && d.sections.length) return 'PER_MACHINE';
  return 'LEGACY';
}

export const MODE_LABEL = {
  LEGACY: 'Theo file đề (như cũ)',
  PER_MACHINE: 'Mỗi máy một đề ngẫu nhiên (cùng ma trận)',
  VARIANTS: 'Theo mã đề, xếp theo chỗ ngồi',
} as const;
