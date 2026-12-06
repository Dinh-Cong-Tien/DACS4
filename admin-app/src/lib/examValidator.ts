// Kiểm tra đề thi phía client – cùng quy tắc với Server (docs/01 Mục 3 "exam_data", docs/02 Mục 4 – gồm v1.9).
import type { Difficulty, ExamData, ExamQuestion, ExamSection, QuestionType } from '../api/types';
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
export const QUESTION_TYPES: readonly QuestionType[] = ['SINGLE', 'MULTIPLE', 'TRUE_FALSE', 'SHORT'];
/** TRUE_FALSE: Server tự đặt phương án (không xáo). */
export const TRUE_FALSE_OPTIONS = ['A. Đúng', 'B. Sai'];
export const MAX_QUESTIONS = 100;
export const MIN_POINTS = 0.25;
export const MAX_POINTS = 100;
export const MAX_IMAGE_BYTES = 512 * 1024;
export const MAX_EXAM_BYTES = 6 * 1024 * 1024;
export const MAX_SHORT_ANSWERS = 10;
export const MAX_SHORT_LEN = 200;

export function validateMeta(input: ExamFormInput): ExamIssue[] {
  const issues: ExamIssue[] = [];
  const title = input.title.trim();
  if (!title) issues.push({ index: null, message: `Chưa nhập tiêu đề ${getTerms().exam}.` });
  else if (title.length > 200) issues.push({ index: null, message: 'Tiêu đề dài quá 200 ký tự.' });
  if (!Number.isInteger(input.durationMinutes) || input.durationMinutes < 1 || input.durationMinutes > 300)
    issues.push({ index: null, message: 'Thời lượng phải là số nguyên từ 1 đến 300 phút.' });
  return issues;
}

/** Kích thước ước tính (byte) của ảnh data URL sau giải mã base64. */
export function decodedBase64Size(b64: string): number {
  const clean = b64.replace(/\s/g, '');
  const pad = clean.endsWith('==') ? 2 : clean.endsWith('=') ? 1 : 0;
  return Math.max(0, Math.floor((clean.length * 3) / 4) - pad);
}

const IMAGE_RE = /^data:image\/(png|jpeg);base64,([A-Za-z0-9+/]+={0,2})$/;

/** Lỗi của trường image (null = hợp lệ). */
export function imageIssue(img: unknown): string | null {
  if (typeof img !== 'string') return '"image" phải là chuỗi data URL.';
  const m = IMAGE_RE.exec(img);
  if (!m) {
    return /^data:image\/[a-z+.-]+;base64,/i.test(img) && !/^data:image\/(png|jpeg);/.test(img)
      ? 'Ảnh chỉ nhận định dạng PNG hoặc JPEG (data:image/png;base64,… / data:image/jpeg;base64,…).'
      : '"image" phải có dạng data:image/png;base64,… hoặc data:image/jpeg;base64,….';
  }
  const size = decodedBase64Size(m[2]);
  if (size > MAX_IMAGE_BYTES) return `Ảnh ${Math.ceil(size / 1024)} KB, tối đa 512 KB.`;
  return null;
}

const byteLength = (s: string) => new TextEncoder().encode(s).length;

export interface ExamValidation {
  questions: ExamQuestion[];
  issues: ExamIssue[];
  /** v1.9: ngân hàng câu hỏi – null = mọi máy làm toàn bộ đề. */
  pickCount: number | null;
  /** v1.17: các phần của đề (mỗi máy nhận `pick` câu từ mỗi phần) – null = không dùng. */
  sections?: ExamSection[] | null;
  /** v1.17: chế độ MÃ ĐỀ. */
  variants?: { count: number; assignment: 'SEAT' } | null;
  /** v1.17: nguồn đề (chỉ hiển thị). */
  source?: ExamData['source'] | null;
}

/** v1.17: khi có `sections` hoặc `pickCount`, kho của đề được tới 500 câu (mỗi máy vẫn nhận ≤ 100). */
export const MAX_POOL_QUESTIONS = 500;
export const MAX_SECTIONS = 20;
export const MIN_VARIANTS = 2;
export const MAX_VARIANTS = 8;
export const DIFFICULTY_VALUES: readonly Difficulty[] = ['EASY', 'MEDIUM', 'HARD'];

/**
 * Kiểm 1 câu (không kiểm "id") theo quy tắc v1.9 – dùng chung cho đề JSON và ngân hàng câu hỏi (21.3 "content").
 * Trả câu đã chuẩn hóa (không có id) hoặc null nếu có lỗi (lỗi đẩy qua `err`).
 */
export function checkQuestionBody(q: any, err: (message: string) => void): Omit<ExamQuestion, 'id'> | null {
  let failed = false;
  const fail = (m: string) => {
    failed = true;
    err(m);
  };
  if (!q || typeof q !== 'object' || Array.isArray(q)) {
    fail('Không phải object câu hỏi.');
    return null;
  }
  if (typeof q.question !== 'string' || !q.question.trim()) {
    fail('Thiếu nội dung câu hỏi ("question").');
  }

  let type: QuestionType = 'SINGLE';
  if (q.type !== undefined && q.type !== null) {
    if (typeof q.type === 'string' && (QUESTION_TYPES as readonly string[]).includes(q.type)) type = q.type as QuestionType;
    else {
      fail('"type" phải là SINGLE, MULTIPLE, TRUE_FALSE hoặc SHORT.');
      return null;
    }
  }

  if (q.points !== undefined && q.points !== null) {
    if (typeof q.points !== 'number' || !Number.isFinite(q.points) || q.points < MIN_POINTS || q.points > MAX_POINTS) {
      fail(`"points" phải là số từ ${String(MIN_POINTS).replace('.', ',')} đến ${MAX_POINTS}.`);
    }
  }
  if (q.image !== undefined && q.image !== null) {
    const m = imageIssue(q.image);
    if (m) fail(m);
  }

  const ca = q.correctAnswer;
  let options: string[] | undefined;
  let correct: string | string[] = ca;

  if (type === 'SINGLE' || type === 'MULTIPLE') {
    const opts = q.options;
    if (!Array.isArray(opts) || opts.length < 2 || opts.length > 6) {
      fail('"options" phải có từ 2 đến 6 phương án.');
    } else {
      opts.forEach((o: unknown, k: number) => {
        const letter = LETTERS[k];
        if (typeof o !== 'string' || !o.startsWith(`${letter}.`)) {
          fail(`Phương án thứ ${k + 1} phải bắt đầu bằng "${letter}. ".`);
        }
      });
      options = opts;
    }
    const optCount = Array.isArray(opts) ? Math.min(opts.length, 6) : 0;
    const range = LETTERS.slice(0, optCount).split('').join(', ');
    if (type === 'SINGLE') {
      if (typeof ca !== 'string' || !/^[A-F]$/.test(ca)) {
        fail('"correctAnswer" phải là 1 chữ cái in hoa (A–F).');
      } else if (LETTERS.indexOf(ca) >= optCount) {
        fail(`Đáp án "${ca}" nằm ngoài các phương án (${range}).`);
      }
    } else {
      if (typeof ca !== 'string' || !/^[A-F]{1,6}$/.test(ca)) {
        fail('Câu chọn nhiều: "correctAnswer" phải là chuỗi chữ cái in hoa (vd. "AC").');
      } else if (new Set(ca).size !== ca.length) {
        fail(`Đáp án "${ca}" có chữ cái bị trùng.`);
      } else {
        const out = [...ca].filter((c) => LETTERS.indexOf(c) >= optCount);
        if (out.length) fail(`Đáp án "${out.join('')}" nằm ngoài các phương án (${range}).`);
        else correct = [...ca].sort().join('');
      }
    }
  } else if (type === 'TRUE_FALSE') {
    options = [...TRUE_FALSE_OPTIONS];
    if (ca !== 'A' && ca !== 'B') fail('Câu Đúng/Sai: "correctAnswer" phải là "A" (Đúng) hoặc "B" (Sai).');
  } else {
    // SHORT: chuỗi hoặc mảng 1–10 chuỗi, mỗi chuỗi 1–200 ký tự
    const arr: unknown[] | null = typeof ca === 'string' ? [ca] : Array.isArray(ca) ? ca : null;
    if (!arr || arr.length < 1 || arr.length > MAX_SHORT_ANSWERS) {
      fail(`Câu trả lời ngắn: "correctAnswer" phải là chuỗi hoặc mảng 1–${MAX_SHORT_ANSWERS} chuỗi.`);
    } else if (arr.some((a) => typeof a !== 'string' || !a.trim() || a.length > MAX_SHORT_LEN)) {
      fail(`Câu trả lời ngắn: mỗi đáp án phải là chuỗi 1–${MAX_SHORT_LEN} ký tự.`);
    } else {
      correct = arr as string[];
    }
  }
  if (failed) return null;
  const out: Omit<ExamQuestion, 'id'> = { question: q.question.trim(), correctAnswer: correct };
  if (q.type !== undefined && q.type !== null) out.type = type;
  if (options) out.options = options;
  if (typeof q.points === 'number') out.points = q.points;
  if (typeof q.image === 'string') out.image = q.image;
  return out;
}

/** Nhận nội dung JSON thô (đã parse). Trả danh sách câu hợp lệ (đã chuẩn hóa như Server lưu) + lỗi. */
export function validateExamData(raw: unknown): ExamValidation {
  const issues: ExamIssue[] = [];
  const root = raw as { questions?: unknown; pickCount?: unknown; sections?: unknown; variants?: unknown; source?: unknown };
  const list = Array.isArray(raw) ? raw : root && typeof root === 'object' && Array.isArray(root.questions) ? root.questions : null;
  if (!list) {
    return { questions: [], issues: [{ index: null, message: 'File phải có dạng { "questions": [ ... ] }.' }], pickCount: null };
  }
  const obj = Array.isArray(raw) ? null : root;
  const hasSections = obj != null && obj.sections !== undefined && obj.sections !== null;
  const hasPick = obj != null && obj.pickCount !== undefined && obj.pickCount !== null;
  const pool = hasSections || hasPick;
  const maxQ = pool ? MAX_POOL_QUESTIONS : MAX_QUESTIONS;
  if (list.length < 1) issues.push({ index: null, message: 'Đề thi chưa có câu hỏi nào.' });
  if (list.length > maxQ) issues.push({ index: null, message: `Đề có ${list.length} câu, tối đa ${maxQ} câu.` });

  let pickCount: number | null = null;
  if (hasSections && hasPick) {
    issues.push({ index: null, message: 'Không dùng "sections" cùng lúc với "pickCount".' });
  } else if (hasPick) {
    const pc = obj!.pickCount;
    const max = Math.max(1, Math.min(list.length, MAX_QUESTIONS));
    if (typeof pc !== 'number' || !Number.isInteger(pc) || pc < 1 || pc > max) {
      issues.push({ index: null, message: `"pickCount" phải là số nguyên từ 1 đến ${max} (số câu của đề, mỗi máy tối đa ${MAX_QUESTIONS} câu).` });
    } else {
      pickCount = pc;
    }
  }
  try {
    const size = byteLength(JSON.stringify(raw));
    if (size > MAX_EXAM_BYTES) issues.push({ index: null, message: `Đề nặng ${(size / 1024 / 1024).toFixed(1)} MB, tối đa 6 MB (giảm kích thước / số ảnh).` });
  } catch {
    /* không stringify được – các lỗi khác sẽ báo */
  }

  const seen = new Map<number, number>();
  const questions: ExamQuestion[] = [];

  list.forEach((q: any, i: number) => {
    const n = i + 1;
    const before = issues.length;
    const err = (message: string) => issues.push({ index: n, message });
    if (q && typeof q === 'object' && !Array.isArray(q)) {
      if (!Number.isInteger(q.id) || q.id <= 0) {
        err('"id" phải là số nguyên dương.');
      } else if (seen.has(q.id)) {
        err(`Trùng id ${q.id} với câu ${seen.get(q.id)}.`);
      } else {
        seen.set(q.id, n);
      }
      if (q.difficulty !== undefined && q.difficulty !== null && !(DIFFICULTY_VALUES as readonly unknown[]).includes(q.difficulty)) {
        err('"difficulty" phải là EASY, MEDIUM hoặc HARD.');
      }
      if (q.topic !== undefined && q.topic !== null && (typeof q.topic !== 'string' || q.topic.length > 100)) {
        err('"topic" phải là chuỗi tối đa 100 ký tự.');
      }
    }
    const body = checkQuestionBody(q, err);
    if (body && issues.length === before) {
      const out: ExamQuestion = { id: q.id, ...body };
      if (Number.isInteger(q.bankId)) out.bankId = q.bankId;
      if (typeof q.topic === 'string' && q.topic.trim()) out.topic = q.topic.trim();
      if (typeof q.difficulty === 'string') out.difficulty = q.difficulty as Difficulty;
      questions.push(out);
    }
  });

  const result: ExamValidation = { questions, issues, pickCount };
  if (hasSections && !hasPick) result.sections = checkSections(obj!.sections, new Set(seen.keys()), issues);
  if (obj && obj.variants !== undefined && obj.variants !== null) result.variants = checkVariants(obj.variants, issues);
  if (obj && obj.source && typeof obj.source === 'object' && !Array.isArray(obj.source)) result.source = obj.source as ExamData['source'];
  return result;
}

/** v1.17 – quy tắc `sections` (docs/02 Mục 4). */
function checkSections(raw: unknown, ids: Set<number>, issues: ExamIssue[]): ExamSection[] | null {
  const gen = (message: string) => issues.push({ index: null, message });
  if (!Array.isArray(raw) || raw.length < 1 || raw.length > MAX_SECTIONS) {
    gen(`"sections" phải có từ 1 đến ${MAX_SECTIONS} phần.`);
    return null;
  }
  const before = issues.length;
  const owner = new Map<number, number>();
  let total = 0;
  const out: ExamSection[] = [];
  raw.forEach((s: any, i: number) => {
    const p = `Phần ${i + 1}`;
    if (!s || typeof s !== 'object' || Array.isArray(s)) {
      gen(`${p}: không phải object.`);
      return;
    }
    const name = typeof s.name === 'string' ? s.name.trim() : '';
    if (!name || name.length > 100) gen(`${p}: "name" phải dài 1–100 ký tự.`);
    const qids: unknown = s.questionIds;
    if (!Array.isArray(qids) || !qids.length) {
      gen(`${p}: "questionIds" không được rỗng.`);
      return;
    }
    for (const id of qids) {
      if (typeof id !== 'number' || !ids.has(id)) gen(`${p}: câu id ${String(id)} không có trong "questions".`);
      else if (owner.has(id)) gen(`${p}: câu id ${id} đã thuộc phần ${owner.get(id)! + 1}.`);
      else owner.set(id, i);
    }
    if (typeof s.pick !== 'number' || !Number.isInteger(s.pick) || s.pick < 1 || s.pick > qids.length) {
      gen(`${p}: "pick" phải là số nguyên từ 1 đến ${qids.length}.`);
    } else total += s.pick;
    if (s.points !== undefined && s.points !== null && (typeof s.points !== 'number' || s.points < MIN_POINTS || s.points > MAX_POINTS)) {
      gen(`${p}: "points" phải là số từ ${String(MIN_POINTS).replace('.', ',')} đến ${MAX_POINTS}.`);
    }
    out.push({ name, pick: s.pick, questionIds: qids as number[], ...(typeof s.points === 'number' ? { points: s.points } : {}) });
  });
  if (total > MAX_QUESTIONS) gen(`Tổng số câu mỗi máy nhận (Σ pick = ${total}) tối đa ${MAX_QUESTIONS}.`);
  return issues.length === before ? out : null;
}

function checkVariants(raw: any, issues: ExamIssue[]): { count: number; assignment: 'SEAT' } | null {
  if (!raw || typeof raw !== 'object' || !Number.isInteger(raw.count) || raw.count < MIN_VARIANTS || raw.count > MAX_VARIANTS || raw.assignment !== 'SEAT') {
    issues.push({ index: null, message: `"variants" phải có dạng { "count": ${MIN_VARIANTS}–${MAX_VARIANTS}, "assignment": "SEAT" }.` });
    return null;
  }
  return { count: raw.count, assignment: 'SEAT' };
}
