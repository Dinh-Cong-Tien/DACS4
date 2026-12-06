import { describe, expect, it } from 'vitest';
import type { ExamAnalytics, ExamAnalyticsQuestion, ExamQuestion } from '../api/types';
import {
  distributionBars,
  fmtCorrectAnswer,
  fmtDistribution,
  fmtPoints,
  fmtRate,
  fmtTopAnswers,
  histogramLabel,
  isCorrectOption,
  matrixCell,
  matrixCellExcel,
  matrixCellText,
  matrixColumns,
  qOptions,
  rateTone,
  sortedRows,
  summarizeExam,
} from './examStats';

const qs: ExamQuestion[] = [
  { id: 1, question: 'a', options: ['A. x', 'B. y'], correctAnswer: 'B' },
  { id: 2, type: 'MULTIPLE', question: 'b', options: ['A. x', 'B. y', 'C. z'], correctAnswer: 'AC', points: 2 },
  { id: 3, type: 'TRUE_FALSE', question: 'c', correctAnswer: 'A', points: 0.5 },
  { id: 4, type: 'SHORT', question: 'd', correctAnswer: ['443', 'cổng 443'], image: 'data:image/png;base64,AAAA' },
];

describe('summarizeExam', () => {
  it('đếm theo loại, tổng điểm, ngân hàng câu hỏi', () => {
    const s = summarizeExam(qs, 3);
    expect(s.total).toBe(4);
    expect(s.byType).toEqual({ SINGLE: 1, MULTIPLE: 1, TRUE_FALSE: 1, SHORT: 1 });
    expect(s.totalPoints).toBe(4.5);
    expect(s.withImage).toBe(1);
    expect(s.perComputer).toBe(3);
    expect(s.uniformPoints).toBe(false);
  });
  it('đề cũ: mọi câu 1 điểm, không pickCount', () => {
    const s = summarizeExam([qs[0]], undefined);
    expect(s).toMatchObject({ total: 1, totalPoints: 1, pickCount: null, perComputer: 1, uniformPoints: true });
  });
});

describe('hiển thị đáp án', () => {
  it('qOptions / isCorrectOption theo loại', () => {
    expect(qOptions(qs[2])).toEqual(['A. Đúng', 'B. Sai']);
    expect(qOptions(qs[3])).toEqual([]);
    expect(isCorrectOption(qs[1], 'A. x')).toBe(true);
    expect(isCorrectOption(qs[1], 'B. y')).toBe(false);
    expect(isCorrectOption(qs[1], 'C. z')).toBe(true);
    expect(isCorrectOption(qs[3], '443')).toBe(false);
  });
  it('fmtCorrectAnswer / fmtPoints / fmtRate', () => {
    expect(fmtCorrectAnswer('MULTIPLE', 'AC')).toBe('A, C');
    expect(fmtCorrectAnswer('TRUE_FALSE', 'B')).toBe('B (Sai)');
    expect(fmtCorrectAnswer('SHORT', ['443', 'cổng 443'])).toBe('443 / cổng 443');
    expect(fmtCorrectAnswer('SINGLE', 'B')).toBe('B');
    expect(fmtPoints(0.25)).toBe('0,25');
    expect(fmtPoints(2)).toBe('2');
    expect(fmtRate(0.32)).toBe('32%');
    expect(fmtRate(0.325)).toBe('32,5%');
    expect(rateTone(0.2)).toBe('crit');
    expect(rateTone(0.5)).toBe('warn');
    expect(rateTone(0.9)).toBe('ok');
    expect(histogramLabel({ from: 0, to: 1 }, false)).toBe('0–<1');
    expect(histogramLabel({ from: 9, to: 10 }, true)).toBe('9–10');
  });
});

const aq = (x: Partial<ExamAnalyticsQuestion> & { id: number }): ExamAnalyticsQuestion => ({
  type: 'SINGLE',
  question: `Câu ${x.id}`,
  points: 1,
  attempts: 2,
  correct: 1,
  blank: 0,
  correctRate: 0.5,
  correctAnswer: 'A',
  distribution: {},
  topAnswers: [],
  ...x,
});

describe('phân tích: phân bố, ma trận', () => {
  it('distributionBars gồm cả phương án 0 lượt và đánh dấu đáp án đúng', () => {
    const q = aq({ id: 2, type: 'MULTIPLE', correctAnswer: 'AC', distribution: { A: 20, C: 15 } });
    expect(distributionBars(q, 4)).toEqual([
      { letter: 'A', count: 20, correct: true },
      { letter: 'B', count: 0, correct: false },
      { letter: 'C', count: 15, correct: true },
      { letter: 'D', count: 0, correct: false },
    ]);
    expect(fmtDistribution(q, 3)).toBe('A: 20 · B: 0 · C: 15');
    expect(distributionBars(aq({ id: 3, type: 'TRUE_FALSE', correctAnswer: 'B', distribution: { A: 1 } })).map((b) => b.letter)).toEqual(['A', 'B']);
    expect(fmtTopAnswers(aq({ id: 4, type: 'SHORT', topAnswers: [{ text: '80', count: 4 }, { text: '8080', count: 1 }] }))).toBe('80 (4) · 8080 (1)');
  });

  it('matrixCell: không nhận / bỏ trống / đúng / sai', () => {
    expect(matrixCell(undefined)).toEqual({ kind: 'none' });
    expect(matrixCell({ value: null, correct: false })).toEqual({ kind: 'blank' });
    expect(matrixCell({ value: 'AC', correct: true })).toEqual({ kind: 'correct', value: 'AC' });
    expect(matrixCell({ value: '80', correct: false })).toEqual({ kind: 'wrong', value: '80' });
    expect(matrixCellText({ kind: 'wrong', value: '80' })).toBe('Sai: 80');
    expect(matrixCellText({ kind: 'none' })).toBe('Không nhận câu này');
    expect(matrixCellExcel({ kind: 'correct', value: 'AC' })).toBe('AC ✓');
    expect(matrixCellExcel({ kind: 'blank' })).toBe('(trống) ✗');
    expect(matrixCellExcel({ kind: 'none' })).toBe('');
  });

  it('matrixColumns theo thứ tự đề, sortedRows theo tên máy tự nhiên', () => {
    const a: ExamAnalytics = {
      examId: 7,
      submissions: 2,
      maxPoints: 4.5,
      avgScore: 5,
      medianScore: 5,
      minScore: 0,
      maxScore: 10,
      avgDurationSeconds: 600,
      histogram: [],
      questions: [aq({ id: 4, correctRate: 0 }), aq({ id: 1, correctRate: 1 })],
      rows: [
        { computerName: 'PC10', studentCode: 'b', studentName: 'B', score: 0, durationSeconds: 60, answers: {} },
        { computerName: 'PC2', studentCode: 'a', studentName: 'A', score: 10, durationSeconds: 60, answers: {} },
      ],
    };
    expect(matrixColumns(a, qs).map((c) => [c.id, c.no])).toEqual([
      [1, 1],
      [4, 4],
    ]);
    expect(sortedRows(a).map((r) => r.computerName)).toEqual(['PC2', 'PC10']);
  });
});
