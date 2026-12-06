import ExcelJS from 'exceljs';
import { describe, expect, it } from 'vitest';
import type { ExamAnalytics, ExamDetail, ExamResults } from '../api/types';
import { EXAM_SHEET_NAMES, buildExamSheets, examXlsxFileName } from './examXlsx';
import { sheetsToWorkbook } from './reportXlsx';

const exam: ExamDetail = {
  id: 7,
  roomId: 1,
  title: 'Kiểm tra 15p Mạng',
  durationMinutes: 15,
  status: 'FINISHED',
  startedAt: '2026-11-20T09:30:00',
  endedAt: '2026-11-20T09:46:00',
  submissionCount: 2,
  examData: {
    pickCount: 2,
    questions: [
      { id: 1, question: 'TCP?', options: ['A. UDP', 'B. TCP'], correctAnswer: 'B' },
      { id: 2, type: 'MULTIPLE', question: 'Transport?', options: ['A. TCP', 'B. IP', 'C. UDP'], correctAnswer: 'AC', points: 2 },
      { id: 4, type: 'SHORT', question: 'HTTPS?', correctAnswer: ['443'] },
    ],
  },
};

const results: ExamResults = {
  examId: 7,
  title: exam.title,
  status: 'FINISHED',
  submissions: [
    { computerId: 2, computerName: 'PC10', studentCode: 'SV2', studentName: 'Trần B', correctCount: 0, totalQuestions: 2, score: 0, autoSubmitted: true, submittedAt: '2026-11-20T09:45:30' },
    { computerId: 1, computerName: 'PC2', studentCode: 'SV1', studentName: 'Nguyễn A', correctCount: 2, totalQuestions: 2, score: 10, autoSubmitted: false, submittedAt: '2026-11-20T09:40:00' },
  ],
  violations: [],
  notSubmitted: [{ computerId: 3, computerName: 'PC3' }],
};

const analytics: ExamAnalytics = {
  examId: 7,
  submissions: 2,
  maxPoints: 4,
  avgScore: 5,
  medianScore: 5,
  minScore: 0,
  maxScore: 10,
  avgDurationSeconds: 750,
  histogram: Array.from({ length: 10 }, (_, i) => ({ from: i, to: i + 1, count: i === 0 || i === 9 ? 1 : 0 })),
  questions: [
    { id: 4, type: 'SHORT', question: 'HTTPS?', points: 1, attempts: 1, correct: 0, blank: 0, correctRate: 0, correctAnswer: ['443'], distribution: {}, topAnswers: [{ text: '80', count: 1 }] },
    { id: 2, type: 'MULTIPLE', question: 'Transport?', points: 2, attempts: 2, correct: 1, blank: 1, correctRate: 0.5, correctAnswer: 'AC', distribution: { A: 1, C: 1 }, topAnswers: [] },
    { id: 1, type: 'SINGLE', question: 'TCP?', points: 1, attempts: 1, correct: 1, blank: 0, correctRate: 1, correctAnswer: 'B', distribution: { B: 1 }, topAnswers: [] },
  ],
  rows: [
    { computerName: 'PC10', studentCode: 'SV2', studentName: 'Trần B', score: 0, durationSeconds: 930, answers: { '2': { value: null, correct: false }, '4': { value: '80', correct: false } } },
    { computerName: 'PC2', studentCode: 'SV1', studentName: 'Nguyễn A', score: 10, durationSeconds: 600, answers: { '1': { value: 'B', correct: true }, '2': { value: 'AC', correct: true } } },
  ],
};

describe('buildExamSheets – Xuất Excel chi tiết', () => {
  const sheets = buildExamSheets(exam, results, analytics);

  it('3 sheet đúng tên; số cột khớp tiêu đề và độ rộng', () => {
    expect(sheets.map((s) => s.name)).toEqual([...EXAM_SHEET_NAMES]);
    for (const s of sheets) {
      expect(s.widths).toHaveLength(s.headers.length);
      for (const r of s.rows) expect(r).toHaveLength(s.headers.length);
    }
  });

  it('Bảng điểm: sắp theo máy, có thời gian làm bài (phút), máy chưa nộp ở cuối', () => {
    const [scores] = sheets;
    expect(scores.rows.map((r) => r[1])).toEqual(['PC2', 'PC10', 'PC3']);
    expect(scores.rows[0][7]).toBe(10);
    expect(scores.rows[1][7]).toBe(15.5);
    expect(scores.rows[1][8]).toBe('Tự nộp');
    expect(scores.rows[0][9]).toBeInstanceOf(Date);
    expect(scores.rows[2][8]).toBe('Chưa nộp');
  });

  it('Chi tiết đáp án: cột theo thứ tự đề, ô ✓/✗/trống', () => {
    const detail = sheets[1];
    expect(detail.headers.slice(5)).toEqual(['Câu 1 (đ/a: B)', 'Câu 2 (đ/a: A, C)', 'Câu 3 (đ/a: 443)']);
    expect(detail.rows[0].slice(1, 2)).toEqual(['PC2']);
    expect(detail.rows[0].slice(5)).toEqual(['B ✓', 'AC ✓', '']);
    expect(detail.rows[1].slice(5)).toEqual(['', '(trống) ✗', '80 ✗']);
  });

  it('Phân tích câu hỏi: câu khó trước, số câu trong đề, phân bố / sai phổ biến', () => {
    const an = sheets[2];
    expect(an.rows.map((r) => r[1])).toEqual([3, 2, 1]);
    expect(an.rows[0][3]).toBe('Trả lời ngắn');
    expect(an.rows[0][8]).toBe(0);
    expect(an.rows[0][11]).toBe('80 (1)');
    expect(an.rows[1][10]).toBe('A: 1 · B: 0 · C: 1');
    expect(an.rows[1][9]).toBe('A, C');
  });

  it('không có analytics → chỉ bảng điểm có dữ liệu', () => {
    const s = buildExamSheets(exam, results, null);
    expect(s[0].rows).toHaveLength(3);
    expect(s[1].rows).toEqual([]);
    expect(s[2].rows).toEqual([]);
  });

  it('dựng được workbook exceljs và ghi ra buffer', async () => {
    const wb = sheetsToWorkbook(ExcelJS, sheets);
    expect(wb.worksheets.map((w) => w.name)).toEqual([...EXAM_SHEET_NAMES]);
    expect(wb.getWorksheet('Chi tiết đáp án')!.getRow(2).getCell(6).value).toBe('B ✓');
    const buf = await wb.xlsx.writeBuffer();
    expect(buf.byteLength).toBeGreaterThan(1000);
  });

  it('tên file', () => {
    expect(examXlsxFileName(exam)).toBe('ChiTiet_Kiem_tra_15p_Mang_7.xlsx');
  });
});

describe('buildExamSheets – v1.15 cột rủi ro + sheet "Gian lận"', () => {
  const risky: ExamResults = {
    ...results,
    submissions: results.submissions.map((s) => (s.computerId === 2 ? { ...s, score: 6, riskScore: 70, riskLevel: 'HIGH' as const, verdict: 'CHEATING' as const, voidScore: true, finalScore: 0 } : { ...s, riskScore: 0, riskLevel: 'NONE' as const, verdict: null, voidScore: false, finalScore: s.score })),
  };
  const sheets = buildExamSheets(exam, risky, analytics, null, []);
  it('Bảng điểm thêm 4 cột, máy chưa nộp để trống', () => {
    const sc = sheets[0];
    expect(sc.headers.slice(-4)).toEqual(['Điểm rủi ro', 'Mức', 'Kết luận', 'Điểm sau xử lý']);
    expect(sc.widths).toHaveLength(sc.headers.length);
    for (const r of sc.rows) expect(r).toHaveLength(sc.headers.length);
    const pc10 = sc.rows.find((r) => r[1] === 'PC10')!;
    expect(pc10.slice(-4)).toEqual([70, 'Cao', 'Gian lận', 0]);
    const pc2 = sc.rows.find((r) => r[1] === 'PC2')!;
    expect(pc2.slice(-4)).toEqual([0, 'Không có dấu hiệu', '', 10]);
    expect(sc.rows[2].slice(-4)).toEqual([null, '', '', null]);
  });
  it('có chi tiết → thêm sheet "Gian lận"; Server cũ → giữ 3 sheet, không thêm cột', () => {
    expect(sheets.map((s) => s.name)).toEqual([...EXAM_SHEET_NAMES, 'Gian lận']);
    const old = buildExamSheets(exam, results, analytics);
    expect(old).toHaveLength(3);
    expect(old[0].headers).toHaveLength(10);
  });
});


describe('buildExamSheets – v1.17 (mã đề, chủ đề)', () => {
  it('chế độ MÃ ĐỀ: cột "Mã đề" sau "Họ tên"; câu ngân hàng: cột Chủ đề + Độ khó', () => {
    const ex: ExamDetail = { ...exam, examData: { ...exam.examData, pickCount: undefined, variants: { count: 2, assignment: 'SEAT' } } };
    const res: ExamResults = { ...results, submissions: results.submissions.map((s, i) => ({ ...s, variantCode: 101 + i })) };
    const ana: ExamAnalytics = { ...analytics, questions: analytics.questions.map((q) => ({ ...q, topic: 'Mạng', difficulty: 'HARD' as const })) };
    const [scores, , analysis] = buildExamSheets(ex, res, ana);
    expect(scores.headers.slice(3, 6)).toEqual(['Họ tên', 'Mã đề', 'Số câu đúng']);
    expect(scores.dateCols).toEqual([10]);
    expect(scores.rows[0][4]).toBe(102); // PC2 (sắp theo tên máy) nhận mã 102
    expect(scores.rows[2][4]).toBeNull();
    expect(scores.rows[0]).toHaveLength(scores.headers.length);
    expect(analysis.headers.slice(-2)).toEqual(['Chủ đề', 'Độ khó (gắn nhãn)']);
    expect(analysis.rows[0].slice(-2)).toEqual(['Mạng', 'Khó']);
  });
  it('đề cũ: không thêm cột', () => {
    const [scores, , analysis] = buildExamSheets(exam, results, analytics);
    expect(scores.headers).not.toContain('Mã đề');
    expect(analysis.headers).not.toContain('Chủ đề');
  });
});
