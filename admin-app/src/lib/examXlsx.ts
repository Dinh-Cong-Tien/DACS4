// v1.9 – "Xuất Excel chi tiết" của một bài kiểm tra: Bảng điểm, Chi tiết đáp án (người × câu), Phân tích câu hỏi.
// Hàm thuần (dữ liệu → SheetSpec) để kiểm thử; dựng file dùng chung `sheetsToWorkbook` / `downloadSheetsXlsx` (reportXlsx.ts).
import type { ExamAnalytics, ExamDetail, ExamResults, IntegrityDetail, IntegrityStudent } from '../api/types';
import { RISK_LEVEL_LABEL, VERDICT_LABEL, buildIntegritySheet, finalScoreOf, riskLevelOf } from './integrity';
import { cap, getTerms } from '../store/termsStore';
import { slug } from './csv';
import { QUESTION_TYPE_LABEL, fmtCorrectAnswer, fmtDistribution, fmtTopAnswers, matrixCell, matrixCellExcel, matrixColumns, qOptions, questionNumbers, sortedRows } from './examStats';
import { excelDate, type CellValue, type SheetSpec } from './reportXlsx';
import { DIFFICULTY_LABEL } from './questionBank';

export const EXAM_SHEET_NAMES = ['Bảng điểm', 'Chi tiết đáp án', 'Phân tích câu hỏi'] as const;

const rowKey = (computerName: string, studentCode: string) => `${computerName}\u0000${studentCode}`;
const minutes = (s: number | null | undefined) => (s == null ? null : Math.round((s / 60) * 10) / 10);
const round2 = (v: number) => Math.round(v * 100) / 100;

/**
 * v1.15: `integrity` (19.1, theo computerId) → Bảng điểm thêm 4 cột Điểm rủi ro, Mức, Kết luận, Điểm sau xử lý
 * (cả khi chỉ bài nộp có `riskScore` – Server mới); `integrityDetails` (19.2 từng máy) → thêm sheet "Gian lận".
 */
export function buildExamSheets(
  exam: ExamDetail,
  results: ExamResults,
  analytics: ExamAnalytics | null,
  integrity?: ReadonlyMap<number, IntegrityStudent> | null,
  integrityDetails?: readonly IntegrityDetail[] | null,
): SheetSpec[] {
  const t = getTerms();
  const tUserCode = cap(t.userCode);
  const tUser = cap(t.user);
  const durations = new Map<string, number | null>();
  for (const r of analytics?.rows ?? []) durations.set(rowKey(r.computerName, r.studentCode), r.durationSeconds);

  const subs = [...results.submissions].sort((a, b) => a.computerName.localeCompare(b.computerName, 'vi', { numeric: true }));
  const withRisk = !!integrity?.size || subs.some((s) => s.riskScore != null);
  const riskCells = (computerId: number, sub?: ExamResults['submissions'][number]): CellValue[] => {
    if (!withRisk) return [];
    const i = integrity?.get(computerId);
    const score = i?.riskScore ?? sub?.riskScore ?? null;
    const level = i?.riskLevel ?? sub?.riskLevel ?? (score == null ? null : riskLevelOf(score));
    const verdict = i ? i.verdict : sub?.verdict ?? null;
    const fin = sub ? finalScoreOf({ score: sub.score, finalScore: i?.finalScore ?? sub.finalScore, verdict, voidScore: i?.voidScore ?? sub.voidScore }) : null;
    return [score, level ? RISK_LEVEL_LABEL[level] : '', verdict ? VERDICT_LABEL[verdict] : '', fin == null ? null : round2(fin)];
  };
  const riskHeaders = withRisk ? ['Điểm rủi ro', 'Mức', 'Kết luận', 'Điểm sau xử lý'] : [];
  // v1.17: cột "Mã đề" (chế độ MÃ ĐỀ) sau "Họ tên".
  const withCode = !!exam.examData.variants || subs.some((s) => s.variantCode != null);
  const codeHeaders = withCode ? ['Mã đề'] : [];
  const code = (v: number | null | undefined): CellValue[] => (withCode ? [v ?? null] : []);
  const scores: SheetSpec = {
    name: EXAM_SHEET_NAMES[0],
    headers: ['STT', 'Máy', tUserCode, 'Họ tên', ...codeHeaders, 'Số câu đúng', 'Tổng số câu', 'Điểm', 'Thời gian làm bài (phút)', 'Hình thức nộp', 'Thời gian nộp', ...riskHeaders],
    widths: [6, 16, 16, 28, ...codeHeaders.map(() => 8), 12, 12, 8, 14, 14, 18, ...riskHeaders.map(() => 14)],
    dateCols: [9 + codeHeaders.length],
    rows: [
      ...subs.map((s, i): CellValue[] => [
        i + 1,
        s.computerName,
        s.studentCode,
        s.studentName,
        ...code(s.variantCode),
        s.correctCount,
        s.totalQuestions,
        round2(s.score),
        minutes(durations.get(rowKey(s.computerName, s.studentCode))),
        s.autoSubmitted ? 'Tự nộp' : `${tUser} nộp`,
        excelDate(s.submittedAt),
        ...riskCells(s.computerId, s),
      ]),
      ...results.notSubmitted.map((m): CellValue[] => ['', m.computerName, '', '', ...code(null), null, null, null, null, 'Chưa nộp', null, ...riskCells(m.computerId)]),
    ],
  };

  const nums = questionNumbers(exam.examData.questions);
  const cols = analytics ? matrixColumns(analytics, exam.examData.questions) : [];
  const detail: SheetSpec = {
    name: EXAM_SHEET_NAMES[1],
    headers: ['STT', 'Máy', tUserCode, 'Họ tên', 'Điểm', ...cols.map((c) => `Câu ${c.no} (đ/a: ${fmtCorrectAnswer(c.q.type, c.q.correctAnswer)})`)],
    widths: [6, 16, 16, 28, 8, ...cols.map(() => 14)],
    dateCols: [],
    rows: analytics
      ? sortedRows(analytics).map((r, i): CellValue[] => [
          i + 1,
          r.computerName,
          r.studentCode,
          r.studentName,
          round2(r.score),
          ...cols.map((c) => matrixCellExcel(matrixCell(r.answers[String(c.id)]))),
        ])
      : [],
  };

  const examQ = new Map(exam.examData.questions.map((q) => [q.id, q]));
  // v1.17: câu từ ngân hàng → thêm cột Chủ đề, Độ khó (gắn nhãn)
  const withTopic = (analytics?.questions ?? []).some((q) => q.topic || q.difficulty);
  const topicHeaders = withTopic ? ['Chủ đề', 'Độ khó (gắn nhãn)'] : [];
  const analysis: SheetSpec = {
    name: EXAM_SHEET_NAMES[2],
    headers: ['Độ khó (hạng)', 'Câu', 'Nội dung', 'Loại', 'Điểm', 'Số lượt', 'Đúng', 'Bỏ trống', 'Tỉ lệ đúng (%)', 'Đáp án đúng', 'Phân bố lựa chọn', 'Đáp án sai phổ biến', ...topicHeaders],
    widths: [10, 6, 48, 14, 8, 10, 8, 10, 12, 20, 32, 36, ...topicHeaders.map(() => 18)],
    dateCols: [],
    rows: (analytics?.questions ?? []).map((q, i): CellValue[] => {
      const eq = examQ.get(q.id);
      const choice = q.type !== 'SHORT';
      return [
        i + 1,
        nums.get(q.id) ?? null,
        q.question,
        QUESTION_TYPE_LABEL[q.type] ?? q.type,
        q.points,
        q.attempts,
        q.correct,
        q.blank,
        Math.round(q.correctRate * 1000) / 10,
        fmtCorrectAnswer(q.type, q.correctAnswer),
        choice ? fmtDistribution(q, eq ? qOptions(eq).length : undefined) : '',
        choice ? '' : fmtTopAnswers(q),
        ...(withTopic ? [q.topic ?? '', q.difficulty ? DIFFICULTY_LABEL[q.difficulty] : ''] : []),
      ];
    }),
  };
  return integrityDetails ? [scores, detail, analysis, buildIntegritySheet(integrityDetails)] : [scores, detail, analysis];
}

export function examXlsxFileName(exam: { id: number; title: string }): string {
  return `ChiTiet_${slug(exam.title)}_${exam.id}.xlsx`;
}
