// Kiểm tra đề thi phía client – cùng quy tắc với Server (docs/01 Mục 3 "exam_data", docs/02 Mục 4).
import type { ExamQuestion } from '../api/types';
import { getTerms } from '../store/termsStore';

export interface ExamIssue {
  /** Số thứ tự câu (1-based) trong file, null nếu lỗi chung. */
  index: number | null;
  message: string;
}

export interface ExamFormInput {
  title: string;
  durationMinutes: number;
}

const LETTERS = 'ABCDEF';

export function validateMeta(input: ExamFormInput): ExamIssue[] {
  const issues: ExamIssue[] = [];
  const title = input.title.trim();
  if (!title) issues.push({ index: null, message: `Chưa nhập tiêu đề ${getTerms().exam}.` });
  else if (title.length > 200) issues.push({ index: null, message: 'Tiêu đề dài quá 200 ký tự.' });
  if (!Number.isInteger(input.durationMinutes) || input.durationMinutes < 1 || input.durationMinutes > 300)
    issues.push({ index: null, message: 'Thời lượng phải là số nguyên từ 1 đến 300 phút.' });
  return issues;
}

/** Nhận nội dung JSON thô (đã parse). Trả danh sách câu hợp lệ + lỗi. */
export function validateExamData(raw: unknown): { questions: ExamQuestion[]; issues: ExamIssue[] } {
  const issues: ExamIssue[] = [];
  const root = raw as { questions?: unknown };
  const list = Array.isArray(raw) ? raw : root && Array.isArray(root.questions) ? root.questions : null;
  if (!list) {
    return { questions: [], issues: [{ index: null, message: 'File phải có dạng { "questions": [ ... ] }.' }] };
  }
  if (list.length < 1) issues.push({ index: null, message: 'Đề thi chưa có câu hỏi nào.' });
  if (list.length > 100) issues.push({ index: null, message: `Đề có ${list.length} câu, tối đa 100 câu.` });

  const seen = new Map<number, number>();
  const questions: ExamQuestion[] = [];

  list.forEach((q: any, i: number) => {
    const n = i + 1;
    const before = issues.length;
    if (!q || typeof q !== 'object') {
      issues.push({ index: n, message: 'Không phải object câu hỏi.' });
      return;
    }
    if (!Number.isInteger(q.id) || q.id <= 0) {
      issues.push({ index: n, message: '"id" phải là số nguyên dương.' });
    } else if (seen.has(q.id)) {
      issues.push({ index: n, message: `Trùng id ${q.id} với câu ${seen.get(q.id)}.` });
    } else {
      seen.set(q.id, n);
    }
    if (typeof q.question !== 'string' || !q.question.trim()) {
      issues.push({ index: n, message: 'Thiếu nội dung câu hỏi ("question").' });
    }
    const opts = q.options;
    if (!Array.isArray(opts) || opts.length < 2 || opts.length > 6) {
      issues.push({ index: n, message: '"options" phải có từ 2 đến 6 phương án.' });
    } else {
      opts.forEach((o: unknown, k: number) => {
        const letter = LETTERS[k];
        if (typeof o !== 'string' || !o.startsWith(`${letter}.`)) {
          issues.push({ index: n, message: `Phương án thứ ${k + 1} phải bắt đầu bằng "${letter}. ".` });
        }
      });
    }
    const ca = q.correctAnswer;
    const optCount = Array.isArray(opts) ? Math.min(opts.length, 6) : 0;
    if (typeof ca !== 'string' || !/^[A-F]$/.test(ca)) {
      issues.push({ index: n, message: '"correctAnswer" phải là 1 chữ cái in hoa (A–F).' });
    } else if (LETTERS.indexOf(ca) >= optCount) {
      issues.push({ index: n, message: `Đáp án "${ca}" nằm ngoài các phương án (${LETTERS.slice(0, optCount).split('').join(', ')}).` });
    }
    if (issues.length === before) {
      questions.push({ id: q.id, question: q.question.trim(), options: opts, correctAnswer: ca });
    }
  });

  return { questions, issues };
}
