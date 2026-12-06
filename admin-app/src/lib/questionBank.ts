// v1.17 – Ngân hàng câu hỏi (docs/03 Mục 21, docs/06 Mục 15): nhãn, độ khó thực tế, bản nháp câu hỏi của hộp soạn,
// mẫu Excel (Chủ đề, Độ khó, Loại, Câu hỏi, A–F, Đáp án, Điểm) → nội dung câu v1.9, xuất Excel, nhập từ đề JSON.
// Hàm thuần để kiểm thử; đọc / ghi file .xlsx (exceljs) nằm ở component.
import type { BankContent, BankQuestion, Difficulty, ExamQuestion, QuestionType } from '../api/types';
import { QUESTION_TYPE_LABEL, fmtPoints } from './examStats';
import { MAX_POINTS, MAX_SHORT_ANSWERS, MIN_POINTS, checkQuestionBody, validateExamData } from './examValidator';
import type { CellValue, SheetSpec } from './reportXlsx';

export const DIFFICULTIES: readonly Difficulty[] = ['EASY', 'MEDIUM', 'HARD'];
export const DIFFICULTY_LABEL: Record<Difficulty, string> = { EASY: 'Dễ', MEDIUM: 'Trung bình', HARD: 'Khó' };
export const DIFFICULTY_SHORT: Record<Difficulty, string> = { EASY: 'Dễ', MEDIUM: 'TB', HARD: 'Khó' };
export const DIFFICULTY_TONE: Record<Difficulty, 'ok' | 'warn' | 'crit'> = { EASY: 'ok', MEDIUM: 'warn', HARD: 'crit' };
export const TYPE_LABEL: Record<QuestionType, string> = QUESTION_TYPE_LABEL;
export const MAX_TOPIC_LEN = 100;
export const MAX_IMPORT_BATCH = 500;
export const MIN_ATTEMPTS_FOR_ACTUAL = 10;
const LETTERS = 'ABCDEF';

/** Bỏ dấu + chữ thường + chỉ giữ chữ / số (so khớp nhãn tiếng Việt nhập tay). */
export function foldKey(s: string): string {
  return s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '');
}

/** Độ khó thực tế theo tỉ lệ đúng – cùng ngưỡng Server (docs/03 Mục 21, contract §4). */
export function actualDifficultyOf(attempts: number, correctRate: number | null): Difficulty | null {
  if (attempts < MIN_ATTEMPTS_FOR_ACTUAL || correctRate == null) return null;
  if (correctRate >= 0.7) return 'EASY';
  if (correctRate >= 0.4) return 'MEDIUM';
  return 'HARD';
}

/** "32% đúng · 45 lượt" / "Chưa có lượt làm" / "4 lượt – chưa đủ dữ liệu". */
export function actualText(q: Pick<BankQuestion, 'attempts' | 'correctRate'>): string {
  if (!q.attempts) return 'Chưa có lượt làm';
  const pct = q.correctRate == null ? '—' : `${Math.round(q.correctRate * 100)}% đúng`;
  return `${pct} · ${q.attempts} lượt`;
}

/** "Gắn Dễ nhưng thực tế Khó" – null nếu không lệch / chưa đủ dữ liệu. */
export function mismatchText(q: Pick<BankQuestion, 'difficulty' | 'actualDifficulty' | 'mismatch'>): string | null {
  if (!q.actualDifficulty || q.actualDifficulty === q.difficulty) return null;
  return `Gắn ${DIFFICULTY_LABEL[q.difficulty]} nhưng thực tế ${DIFFICULTY_LABEL[q.actualDifficulty]}`;
}

/** Nội dung câu (ngân hàng) → câu v1.9 để dùng lại các thành phần hiển thị (QuestionAnswers…). */
export function contentToQuestion(c: BankContent, id = 1): ExamQuestion {
  const q: ExamQuestion = { id, type: c.type, question: c.question, correctAnswer: c.correctAnswer };
  if (c.options) q.options = c.options;
  if (c.points != null) q.points = c.points;
  if (c.image) q.image = c.image;
  return q;
}

/** Bỏ tiền tố "A. " của phương án. */
export const stripLetter = (o: string) => o.replace(/^\s*[A-Fa-f]\s*[.)]\s*/, '');

/** Khóa so trùng phía client – cùng cách chuẩn hóa của content_hash Server (chưa băm). */
export function contentKey(c: Pick<BankContent, 'type' | 'question' | 'options'>): string {
  const norm = (s: string) => s.toLowerCase().replace(/\s+/g, ' ').trim();
  return [c.type ?? 'SINGLE', norm(c.question), ...(c.type === 'TRUE_FALSE' ? [] : (c.options ?? []).map((o) => norm(stripLetter(o))))].join('\u0001');
}

/** Rút gọn nội dung câu cho bảng. */
export function shortText(s: string, max = 140): string {
  const one = s.replace(/\s+/g, ' ').trim();
  return one.length > max ? one.slice(0, max - 1) + '…' : one;
}

// ---------------- Bản nháp của hộp "Soạn câu hỏi" ----------------

export interface QuestionDraft {
  type: QuestionType;
  question: string;
  /** Phương án không có tiền tố chữ cái (SINGLE / MULTIPLE). */
  options: string[];
  /** Chỉ số phương án đúng (SINGLE: 1 phần tử). */
  correct: number[];
  /** TRUE_FALSE: "A" = Đúng, "B" = Sai. */
  tf: 'A' | 'B';
  /** SHORT: các cách viết được chấp nhận. */
  shortAnswers: string[];
  points: string;
  image: string | null;
  topic: string;
  difficulty: Difficulty;
  shared: boolean;
}

export function emptyDraft(topic = '', difficulty: Difficulty = 'MEDIUM', shared = false): QuestionDraft {
  return { type: 'SINGLE', question: '', options: ['', '', '', ''], correct: [0], tf: 'A', shortAnswers: [''], points: '1', image: null, topic, difficulty, shared };
}

export function draftFromQuestion(q: Pick<BankQuestion, 'content' | 'topic' | 'difficulty' | 'shared'>): QuestionDraft {
  const c = q.content;
  const d = emptyDraft(q.topic, q.difficulty, q.shared);
  d.type = c.type ?? 'SINGLE';
  d.question = c.question;
  d.points = c.points != null ? fmtPoints(c.points) : '1';
  d.image = c.image ?? null;
  if (d.type === 'SINGLE' || d.type === 'MULTIPLE') {
    d.options = (c.options ?? []).map(stripLetter);
    const ca = typeof c.correctAnswer === 'string' ? c.correctAnswer : '';
    d.correct = [...ca].map((ch) => LETTERS.indexOf(ch)).filter((i) => i >= 0);
  } else if (d.type === 'TRUE_FALSE') {
    d.tf = c.correctAnswer === 'B' ? 'B' : 'A';
  } else {
    d.shortAnswers = Array.isArray(c.correctAnswer) ? [...c.correctAnswer] : [String(c.correctAnswer ?? '')];
  }
  return d;
}

/** "1,5" / "1.5" → 1.5; rỗng → null; sai → NaN. */
export function parsePoints(s: string): number | null {
  const t = s.trim().replace(',', '.');
  if (!t) return null;
  return /^\d+(\.\d+)?$/.test(t) ? Number(t) : NaN;
}

export interface DraftResult {
  content: BankContent | null;
  errors: string[];
}

/** Bản nháp → content (định dạng v1.9 không id) + lỗi tiếng Việt (kiểm bằng validator chung). */
export function draftToContent(d: QuestionDraft): DraftResult {
  const errors: string[] = [];
  const topic = d.topic.trim();
  if (!topic) errors.push('Chưa nhập chủ đề.');
  else if (topic.length > MAX_TOPIC_LEN) errors.push(`Chủ đề dài quá ${MAX_TOPIC_LEN} ký tự.`);
  const pts = parsePoints(d.points);
  if (pts != null && (!Number.isFinite(pts) || pts < MIN_POINTS || pts > MAX_POINTS)) errors.push(`Điểm phải từ ${fmtPoints(MIN_POINTS)} đến ${MAX_POINTS}.`);
  const raw: Record<string, unknown> = { type: d.type, question: d.question };
  if (d.type === 'SINGLE' || d.type === 'MULTIPLE') {
    const opts = d.options.map((o) => o.trim());
    if (opts.some((o) => !o)) errors.push('Có phương án đang để trống.');
    raw.options = opts.map((o, i) => `${LETTERS[i] ?? '?'}. ${o}`);
    const letters = [...new Set(d.correct)].filter((i) => i >= 0 && i < opts.length).sort((a, b) => a - b).map((i) => LETTERS[i]);
    if (!letters.length) errors.push('Chưa đánh dấu đáp án đúng.');
    else if (d.type === 'SINGLE' && letters.length > 1) errors.push('Câu chọn 1 chỉ có 1 đáp án đúng.');
    raw.correctAnswer = d.type === 'SINGLE' ? letters[0] : letters.join('');
  } else if (d.type === 'TRUE_FALSE') {
    raw.correctAnswer = d.tf;
  } else {
    const ans = d.shortAnswers.map((a) => a.trim()).filter(Boolean);
    if (!ans.length) errors.push('Chưa nhập đáp án chấp nhận.');
    raw.correctAnswer = ans;
  }
  if (pts != null && Number.isFinite(pts)) raw.points = pts;
  if (d.image) raw.image = d.image;
  if (errors.length) return { content: null, errors };
  const body = checkQuestionBody(raw, (m) => errors.push(friendly(m)));
  if (!body || errors.length) return { content: null, errors: [...new Set(errors)] };
  return { content: bodyToContent(body, d.type), errors: [] };
}

function bodyToContent(body: Omit<ExamQuestion, 'id'>, type: QuestionType): BankContent {
  const c: BankContent = { type, question: body.question, correctAnswer: body.correctAnswer };
  // TRUE_FALSE: Server tự đặt phương án "A. Đúng" / "B. Sai" → không gửi.
  if (body.options && type !== 'TRUE_FALSE') c.options = body.options;
  if (body.points != null) c.points = body.points;
  if (body.image) c.image = body.image;
  return c;
}

// ---------------- Mẫu Excel ----------------

export const TEMPLATE_HEADERS = ['Chủ đề', 'Độ khó', 'Loại', 'Câu hỏi', 'A', 'B', 'C', 'D', 'E', 'F', 'Đáp án', 'Điểm'] as const;
export const TEMPLATE_WIDTHS = [22, 12, 14, 60, 22, 22, 22, 22, 16, 16, 14, 8];
export const TEMPLATE_SHEET_NAME = 'Câu hỏi';
export const TEMPLATE_FILE_NAME = 'MauNganHangCauHoi.xlsx';

const TEMPLATE_SAMPLES: CellValue[][] = [
  ['Mạng máy tính', 'Dễ', 'Chọn 1', 'Giao thức nào cung cấp kết nối tin cậy ở tầng Transport?', 'UDP', 'TCP', 'IP', 'ICMP', null, null, 'B', 1],
  ['Mạng máy tính', 'Trung bình', 'Chọn nhiều', 'Chọn TẤT CẢ các giao thức thuộc tầng Transport.', 'TCP', 'IP', 'UDP', 'ARP', null, null, 'AC', 2],
  ['Mạng máy tính', 'Dễ', 'Đúng/Sai', 'Địa chỉ 127.0.0.1 là địa chỉ loopback.', null, null, null, null, null, null, 'Đúng', 1],
  ['Hệ điều hành', 'Khó', 'Trả lời ngắn', 'Cổng mặc định của HTTPS là?', null, null, null, null, null, null, '443 | cổng 443', 1],
];

/** Sheet mẫu (tiêu đề + 4 dòng ví dụ đủ 4 loại câu). */
export function templateSheet(): SheetSpec {
  return { name: TEMPLATE_SHEET_NAME, headers: [...TEMPLATE_HEADERS], widths: TEMPLATE_WIDTHS, rows: TEMPLATE_SAMPLES.map((r) => [...r]), dateCols: [] };
}

export function parseDifficulty(s: string): Difficulty | null {
  const k = foldKey(s);
  if (!k) return null;
  if (k === 'easy' || k === 'de') return 'EASY';
  if (k === 'medium' || k === 'trungbinh' || k === 'tb' || k === 'vua') return 'MEDIUM';
  if (k === 'hard' || k === 'kho') return 'HARD';
  return null;
}

export function parseType(s: string): QuestionType | null {
  const k = foldKey(s);
  if (!k) return null;
  if (['single', 'chon1', 'chonmot', 'motdapan', '1dapan'].includes(k)) return 'SINGLE';
  if (['multiple', 'chonnhieu', 'nhieudapan'].includes(k)) return 'MULTIPLE';
  if (['truefalse', 'dungsai', 'ds', 'tf'].includes(k)) return 'TRUE_FALSE';
  if (['short', 'traloingan', 'dienngan', 'dien', 'tuluanngan'].includes(k)) return 'SHORT';
  return null;
}

/** Giá trị ô exceljs (chuỗi, số, rich text, công thức, hyperlink…) → chuỗi. */
export function cellText(v: unknown): string {
  if (v == null) return '';
  if (typeof v === 'string') return v.trim();
  if (typeof v === 'number' || typeof v === 'boolean') return String(v);
  if (v instanceof Date) return v.toISOString();
  if (typeof v === 'object') {
    const o = v as { richText?: { text: string }[]; text?: unknown; result?: unknown };
    if (Array.isArray(o.richText)) return o.richText.map((r) => r.text).join('').trim();
    if (o.result !== undefined) return cellText(o.result);
    if (o.text !== undefined) return cellText(o.text);
  }
  return String(v).trim();
}

export interface ImportRow {
  /** Số dòng trong file (Excel: số dòng thật, tính cả dòng tiêu đề; JSON: thứ tự câu). */
  rowNo: number;
  topic: string | null;
  difficulty: Difficulty | null;
  content: BankContent | null;
  /** Nội dung câu như trong file (kể cả khi câu lỗi) – để người nhập nhận ra dòng nào hỏng. */
  questionText: string | null;
  errors: string[];
}

/** Vị trí cột theo tiêu đề (không phân biệt hoa thường / dấu); thiếu tiêu đề → dùng thứ tự mẫu. */
export function headerIndex(header: unknown[]): number[] {
  const keys = header.map((h) => foldKey(cellText(h)));
  const want = TEMPLATE_HEADERS.map((h) => foldKey(h));
  const alias: Record<string, string[]> = {
    [foldKey('Chủ đề')]: ['topic', 'chude'],
    [foldKey('Độ khó')]: ['difficulty', 'dokho'],
    [foldKey('Loại')]: ['type', 'loai', 'loaicau'],
    [foldKey('Câu hỏi')]: ['question', 'cauhoi', 'noidung'],
    [foldKey('Đáp án')]: ['answer', 'dapan', 'dapandung', 'correctanswer'],
    [foldKey('Điểm')]: ['points', 'diem'],
  };
  const found = want.map((w) => {
    const names = alias[w] ?? [w];
    return keys.findIndex((k) => names.includes(k));
  });
  return found.every((i) => i < 0) ? want.map((_, i) => i) : found;
}

/** true nếu dòng không có ô nào có chữ. */
export const isBlankRow = (cells: unknown[]) => cells.every((c) => !cellText(c));

/** 1 dòng Excel theo mẫu → câu ngân hàng (chưa áp chủ đề / độ khó mặc định). */
export function parseTemplateRow(cells: unknown[], idx: number[], rowNo: number): ImportRow {
  const get = (h: (typeof TEMPLATE_HEADERS)[number]) => {
    const i = idx[TEMPLATE_HEADERS.indexOf(h)];
    return i == null || i < 0 ? '' : cellText(cells[i]);
  };
  const errors: string[] = [];
  const topicRaw = get('Chủ đề');
  const topic = topicRaw ? topicRaw.trim() : null;
  if (topic && topic.length > MAX_TOPIC_LEN) errors.push(`Chủ đề dài quá ${MAX_TOPIC_LEN} ký tự.`);
  const diffRaw = get('Độ khó');
  const difficulty = parseDifficulty(diffRaw);
  if (diffRaw && !difficulty) errors.push(`Độ khó "${diffRaw}" không hợp lệ (Dễ / Trung bình / Khó).`);
  const options = (['A', 'B', 'C', 'D', 'E', 'F'] as const).map((l) => get(l));
  const lastFilled = options.reduce((m, o, i) => (o ? i : m), -1);
  const opts = options.slice(0, lastFilled + 1);
  if (opts.some((o) => !o)) errors.push('Các phương án phải liền nhau từ cột A (không bỏ trống ở giữa).');
  const answer = get('Đáp án');
  const typeRaw = get('Loại');
  let type = parseType(typeRaw);
  if (typeRaw && !type) errors.push(`Loại "${typeRaw}" không hợp lệ (Chọn 1 / Chọn nhiều / Đúng/Sai / Trả lời ngắn).`);
  if (!type && !typeRaw) {
    // Suy loại từ dữ liệu
    if (opts.length >= 2) type = answer.replace(/[^A-Fa-f]/g, '').length > 1 ? 'MULTIPLE' : 'SINGLE';
    else type = parseTf(answer) ? 'TRUE_FALSE' : 'SHORT';
  }
  const raw: Record<string, unknown> = { type, question: get('Câu hỏi') };
  if (type === 'SINGLE' || type === 'MULTIPLE') {
    raw.options = opts.map((o, i) => `${LETTERS[i]}. ${stripLetter(o)}`);
    const letters = answer.toUpperCase().replace(/[^A-Z]/g, '');
    raw.correctAnswer = type === 'MULTIPLE' ? [...letters].sort().join('') : letters;
  } else if (type === 'TRUE_FALSE') {
    const tf = parseTf(answer);
    if (!tf) errors.push('Câu Đúng/Sai: đáp án phải là "Đúng" hoặc "Sai".');
    raw.correctAnswer = tf ?? '';
  } else if (type === 'SHORT') {
    const arr = answer
      .split(/\s*[|;\n]\s*/)
      .map((a) => a.trim())
      .filter(Boolean);
    if (arr.length > MAX_SHORT_ANSWERS) errors.push(`Tối đa ${MAX_SHORT_ANSWERS} cách viết đáp án.`);
    raw.correctAnswer = arr;
  }
  const ptsRaw = get('Điểm');
  if (ptsRaw) {
    const p = parsePoints(ptsRaw);
    if (p == null || !Number.isFinite(p)) errors.push(`Điểm "${ptsRaw}" không hợp lệ.`);
    else raw.points = p;
  }
  let content: BankContent | null = null;
  if (type && !errors.length) {
    const body = checkQuestionBody(raw, (m) => errors.push(friendly(m)));
    if (body && !errors.length) content = bodyToContent(body, type);
  }
  return { rowNo, topic, difficulty, content, questionText: get('Câu hỏi').trim() || null, errors };
}

function parseTf(s: string): 'A' | 'B' | null {
  const k = foldKey(s);
  if (['a', 'dung', 'd', 'true', 't', 'yes', '1'].includes(k)) return 'A';
  if (['b', 'sai', 's', 'false', 'f', 'no', '0'].includes(k)) return 'B';
  return null;
}

/** Thông điệp validator (tên trường JSON) → lời dễ hiểu cho người nhập Excel. */
function friendly(m: string): string {
  return m
    .replace('Thiếu nội dung câu hỏi ("question").', 'Chưa nhập nội dung câu hỏi.')
    .replace('"options" phải có từ 2 đến 6 phương án.', 'Câu chọn đáp án cần từ 2 đến 6 phương án (cột A–F).')
    .replace('"correctAnswer" phải là 1 chữ cái in hoa (A–F).', 'Đáp án phải là 1 chữ cái A–F.')
    .replace('Câu chọn nhiều: "correctAnswer" phải là chuỗi chữ cái in hoa (vd. "AC").', 'Câu chọn nhiều: đáp án là các chữ cái, vd. AC.')
    .replace(/Câu trả lời ngắn: "correctAnswer" phải là chuỗi hoặc mảng 1–\d+ chuỗi\./, 'Câu trả lời ngắn: chưa có đáp án chấp nhận.');
}

/** Bảng Excel (mảng dòng, dòng đầu là tiêu đề) → các dòng nhập. Dòng trống bị bỏ. */
export function parseTemplateRows(table: unknown[][]): ImportRow[] {
  if (!table.length) return [];
  const idx = headerIndex(table[0] ?? []);
  const out: ImportRow[] = [];
  table.slice(1).forEach((cells, i) => {
    if (!cells || isBlankRow(cells)) return;
    out.push(parseTemplateRow(cells, idx, i + 2));
  });
  return out;
}

/** File đề JSON v1.9 → các dòng nhập (giữ topic / difficulty nếu câu có). */
export function parseJsonImport(raw: unknown): { rows: ImportRow[]; error: string | null } {
  const root = raw as { questions?: unknown };
  const list = Array.isArray(raw) ? raw : root && typeof root === 'object' && Array.isArray(root.questions) ? (root.questions as unknown[]) : null;
  if (!list) return { rows: [], error: 'File phải có dạng { "questions": [ ... ] }.' };
  const rows: ImportRow[] = list.map((q: any, i) => {
    const errors: string[] = [];
    const body = checkQuestionBody(q, (m) => errors.push(m));
    const topic = q && typeof q.topic === 'string' && q.topic.trim() ? q.topic.trim().slice(0, MAX_TOPIC_LEN) : null;
    const difficulty = q && typeof q.difficulty === 'string' ? parseDifficulty(q.difficulty) : null;
    const questionText = q && typeof q.question === 'string' && q.question.trim() ? q.question.trim() : null;
    return { rowNo: i + 1, topic, difficulty, content: body && !errors.length ? bodyToContent(body, (q.type as QuestionType) ?? 'SINGLE') : null, questionText, errors };
  });
  // Lỗi chung của đề (vd. quá 6 MB) không chặn nhập từng câu; chỉ báo khi không có câu nào.
  if (!rows.length) return { rows, error: validateExamData(raw).issues[0]?.message ?? 'File không có câu hỏi.' };
  return { rows, error: null };
}

export type ImportStatus = { kind: 'ok' } | { kind: 'error'; message: string } | { kind: 'dup'; ofRow: number };

/** Trạng thái từng dòng sau khi áp chủ đề / độ khó mặc định + phát hiện trùng trong file. */
export function importStatuses(rows: ImportRow[], defaultTopic: string, defaultDifficulty: Difficulty | null): ImportStatus[] {
  const seen = new Map<string, number>();
  return rows.map((r) => {
    if (r.errors.length || !r.content) return { kind: 'error', message: r.errors.join(' ') || 'Câu hỏi không hợp lệ.' };
    if (!r.topic && !defaultTopic.trim()) return { kind: 'error', message: 'Thiếu chủ đề (điền cột Chủ đề hoặc chọn chủ đề mặc định).' };
    if (!r.difficulty && !defaultDifficulty) return { kind: 'error', message: 'Thiếu độ khó (điền cột Độ khó hoặc chọn độ khó mặc định).' };
    const key = contentKey(r.content);
    const prev = seen.get(key);
    if (prev != null) return { kind: 'dup', ofRow: prev };
    seen.set(key, r.rowNo);
    return { kind: 'ok' };
  });
}

/** Chia mảng thành các lô ≤ size (21.7 nhận ≤ 500 câu mỗi lần). */
export function chunk<T>(arr: T[], size = MAX_IMPORT_BATCH): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < arr.length; i += size) out.push(arr.slice(i, i + size));
  return out;
}

// ---------------- Xuất Excel (cùng mẫu → nhập lại được) ----------------

export function exportRow(q: Pick<BankQuestion, 'topic' | 'difficulty' | 'content'>): CellValue[] {
  const c = q.content;
  const type = c.type ?? 'SINGLE';
  const opts = type === 'SINGLE' || type === 'MULTIPLE' ? (c.options ?? []).map(stripLetter) : [];
  const letters = Array.from({ length: 6 }, (_, i) => opts[i] ?? null);
  let answer: string;
  if (type === 'TRUE_FALSE') answer = c.correctAnswer === 'B' ? 'Sai' : 'Đúng';
  else if (Array.isArray(c.correctAnswer)) answer = c.correctAnswer.join(' | ');
  else answer = String(c.correctAnswer);
  return [q.topic, DIFFICULTY_LABEL[q.difficulty], TYPE_LABEL[type], c.question, ...letters, answer, c.points ?? 1];
}

export function exportSheet(items: Pick<BankQuestion, 'topic' | 'difficulty' | 'content'>[]): SheetSpec {
  return { name: TEMPLATE_SHEET_NAME, headers: [...TEMPLATE_HEADERS], widths: TEMPLATE_WIDTHS, rows: items.map(exportRow), dateCols: [] };
}

export function exportFileName(now = new Date()): string {
  const p = (n: number) => String(n).padStart(2, '0');
  return `NganHangCauHoi_${now.getFullYear()}${p(now.getMonth() + 1)}${p(now.getDate())}.xlsx`;
}
