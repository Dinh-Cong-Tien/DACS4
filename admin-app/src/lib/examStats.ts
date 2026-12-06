// v1.9 – Bài kiểm tra chuyên sâu: hàm thuần cho tóm tắt đề, hiển thị đáp án, phân tích sau thi (docs/03 Mục 4.7).
import type { ExamAnalytics, ExamAnalyticsAnswer, ExamAnalyticsQuestion, ExamQuestion, QuestionType } from '../api/types';
import { TRUE_FALSE_OPTIONS } from './examValidator';

export const QUESTION_TYPE_LABEL: Record<QuestionType, string> = {
  SINGLE: 'Chọn 1',
  MULTIPLE: 'Chọn nhiều',
  TRUE_FALSE: 'Đúng/Sai',
  SHORT: 'Trả lời ngắn',
};
export const QUESTION_TYPE_ORDER: QuestionType[] = ['SINGLE', 'MULTIPLE', 'TRUE_FALSE', 'SHORT'];

export const qType = (q: { type?: QuestionType | null }): QuestionType => q.type ?? 'SINGLE';
export const qPoints = (q: { points?: number | null }): number => q.points ?? 1;

/** Phương án hiển thị (TRUE_FALSE thiếu options → "A. Đúng", "B. Sai"; SHORT → []). */
export function qOptions(q: ExamQuestion): string[] {
  const t = qType(q);
  if (t === 'SHORT') return [];
  if (t === 'TRUE_FALSE') return q.options?.length ? q.options : TRUE_FALSE_OPTIONS;
  return q.options ?? [];
}

/** Phương án `opt` ("B. TCP") có thuộc đáp án đúng không (SINGLE/MULTIPLE/TRUE_FALSE). */
export function isCorrectOption(q: { correctAnswer: string | string[] }, opt: string): boolean {
  if (typeof q.correctAnswer !== 'string') return false;
  const letter = opt.charAt(0);
  return /^[A-F]$/.test(letter) && opt.charAt(1) === '.' && q.correctAnswer.includes(letter);
}

/** "443 / cổng 443" cho SHORT; "A, C" cho MULTIPLE; "A (Đúng)" cho TRUE_FALSE. */
export function fmtCorrectAnswer(type: QuestionType, ca: string | string[]): string {
  if (Array.isArray(ca)) return ca.join(' / ');
  if (type === 'TRUE_FALSE') return ca === 'A' ? 'A (Đúng)' : ca === 'B' ? 'B (Sai)' : ca;
  if (type === 'MULTIPLE') return ca.split('').join(', ');
  return ca;
}

/** 1 → "1", 0.25 → "0,25", 2.5 → "2,5". */
export function fmtPoints(p: number): string {
  return (Math.round(p * 100) / 100).toString().replace('.', ',');
}

export interface ExamSummaryInfo {
  total: number;
  byType: Record<QuestionType, number>;
  totalPoints: number;
  withImage: number;
  pickCount: number | null;
  /** Câu mỗi máy nhận (= pickCount hoặc toàn bộ). */
  perComputer: number;
  /** Mọi câu cùng điểm? (ngân hàng câu hỏi: điểm tối đa mỗi máy có thể khác nhau). */
  uniformPoints: boolean;
}

export function summarizeExam(questions: ExamQuestion[], pickCount: number | null | undefined): ExamSummaryInfo {
  const byType: Record<QuestionType, number> = { SINGLE: 0, MULTIPLE: 0, TRUE_FALSE: 0, SHORT: 0 };
  let totalPoints = 0;
  let withImage = 0;
  for (const q of questions) {
    byType[qType(q)]++;
    totalPoints += qPoints(q);
    if (q.image) withImage++;
  }
  const pts = new Set(questions.map(qPoints));
  const pc = pickCount ?? null;
  return {
    total: questions.length,
    byType,
    totalPoints: Math.round(totalPoints * 100) / 100,
    withImage,
    pickCount: pc,
    perComputer: pc ?? questions.length,
    uniformPoints: pts.size <= 1,
  };
}

// ---------------- Phân tích sau thi ----------------

/** Map id câu → số thứ tự trong đề (1-based). */
export function questionNumbers(questions: { id: number }[]): Map<number, number> {
  return new Map(questions.map((q, i) => [q.id, i + 1]));
}

export type MatrixCell =
  | { kind: 'none' } // máy không nhận câu này (ngân hàng câu hỏi)
  | { kind: 'blank' }
  | { kind: 'correct'; value: string }
  | { kind: 'wrong'; value: string };

export function matrixCell(a: ExamAnalyticsAnswer | undefined): MatrixCell {
  if (!a) return { kind: 'none' };
  if (a.value == null || a.value === '') return a.correct ? { kind: 'correct', value: '' } : { kind: 'blank' };
  return a.correct ? { kind: 'correct', value: a.value } : { kind: 'wrong', value: a.value };
}

/** Tooltip / nội dung ô của ma trận. */
export function matrixCellText(c: MatrixCell): string {
  switch (c.kind) {
    case 'none':
      return 'Không nhận câu này';
    case 'blank':
      return 'Bỏ trống';
    case 'correct':
      return `Đúng: ${c.value || '—'}`;
    case 'wrong':
      return `Sai: ${c.value}`;
  }
}

/** Ký hiệu ô cho Excel: "AC ✓", "B ✗", "(trống) ✗", "" (không nhận). */
export function matrixCellExcel(c: MatrixCell): string {
  switch (c.kind) {
    case 'none':
      return '';
    case 'blank':
      return '(trống) ✗';
    case 'correct':
      return `${c.value} ✓`.trim();
    case 'wrong':
      return `${c.value} ✗`;
  }
}

/** Cột của ma trận: câu hỏi theo thứ tự trong đề (câu không có trong analytics bị bỏ). */
export function matrixColumns(analytics: ExamAnalytics, examQuestions: { id: number }[]): { id: number; no: number; q: ExamAnalyticsQuestion }[] {
  const byId = new Map(analytics.questions.map((q) => [q.id, q]));
  const cols: { id: number; no: number; q: ExamAnalyticsQuestion }[] = [];
  examQuestions.forEach((eq, i) => {
    const q = byId.get(eq.id);
    if (q) cols.push({ id: eq.id, no: i + 1, q });
  });
  // Câu có trong analytics nhưng không còn trong đề (không nên xảy ra) → cuối
  let extra = examQuestions.length;
  for (const q of analytics.questions) if (!cols.some((c) => c.id === q.id)) cols.push({ id: q.id, no: ++extra, q });
  return cols;
}

/** Hàng ma trận sắp theo tên máy (tự nhiên). */
export function sortedRows(analytics: ExamAnalytics) {
  return [...analytics.rows].sort((a, b) => a.computerName.localeCompare(b.computerName, 'vi', { numeric: true }));
}

/** Phân bố lựa chọn: mọi chữ cái của phương án (kể cả 0 lượt) theo thứ tự A… */
export function distributionBars(q: ExamAnalyticsQuestion, optionCount?: number): { letter: string; count: number; correct: boolean }[] {
  const ca = typeof q.correctAnswer === 'string' ? q.correctAnswer : '';
  const letters = new Set(Object.keys(q.distribution));
  const n = optionCount ?? (q.type === 'TRUE_FALSE' ? 2 : 0);
  for (let i = 0; i < n; i++) letters.add('ABCDEF'[i]);
  for (const c of ca) letters.add(c);
  return [...letters].sort().map((letter) => ({ letter, count: q.distribution[letter] ?? 0, correct: ca.includes(letter) }));
}

export function fmtDistribution(q: ExamAnalyticsQuestion, optionCount?: number): string {
  return distributionBars(q, optionCount)
    .map((b) => `${b.letter}: ${b.count}`)
    .join(' · ');
}

export function fmtTopAnswers(q: ExamAnalyticsQuestion): string {
  return q.topAnswers.map((a) => `${a.text} (${a.count})`).join(' · ');
}

/** 0.32 → "32%"; 0.325 → "32,5%". */
export function fmtRate(r: number): string {
  return `${(Math.round(r * 1000) / 10).toString().replace('.', ',')}%`;
}

/** Mức độ khó theo tỉ lệ đúng – tô màu thanh. */
export function rateTone(r: number): 'crit' | 'warn' | 'ok' {
  return r < 0.4 ? 'crit' : r < 0.7 ? 'warn' : 'ok';
}

/** Khoảng điểm histogram: [0,1) … [9,10]. */
export function histogramLabel(h: { from: number; to: number }, last: boolean): string {
  return last ? `${h.from}–${h.to}` : `${h.from}–<${h.to}`;
}
