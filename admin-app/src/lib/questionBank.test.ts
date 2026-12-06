import { describe, expect, it } from 'vitest';
import type { BankQuestion } from '../api/types';
import {
  actualDifficultyOf,
  actualText,
  chunk,
  contentKey,
  contentToQuestion,
  draftFromQuestion,
  draftToContent,
  emptyDraft,
  exportRow,
  exportSheet,
  headerIndex,
  importStatuses,
  mismatchText,
  parseDifficulty,
  parseJsonImport,
  parseTemplateRows,
  parseType,
  shortText,
  templateSheet,
  TEMPLATE_HEADERS,
} from './questionBank';

const H = [...TEMPLATE_HEADERS];
const bq = (over: Partial<BankQuestion> = {}): BankQuestion => ({
  id: 1,
  ownerId: 2,
  ownerUsername: 'gv.nam',
  mine: true,
  topic: 'Mạng máy tính',
  difficulty: 'EASY',
  type: 'SINGLE',
  shared: false,
  content: { type: 'SINGLE', question: 'Q?', options: ['A. x', 'B. y'], correctAnswer: 'B', points: 1 },
  timesUsed: 0,
  attempts: 0,
  correctRate: null,
  actualDifficulty: null,
  mismatch: false,
  createdAt: null,
  updatedAt: null,
  ...over,
});

describe('nhãn & độ khó thực tế', () => {
  it('ngưỡng giống Server: < 10 lượt → null; ≥ 0,7 Dễ; ≥ 0,4 TB; còn lại Khó', () => {
    expect(actualDifficultyOf(9, 0.1)).toBeNull();
    expect(actualDifficultyOf(10, 0.7)).toBe('EASY');
    expect(actualDifficultyOf(10, 0.4)).toBe('MEDIUM');
    expect(actualDifficultyOf(45, 0.32)).toBe('HARD');
    expect(actualDifficultyOf(45, null)).toBeNull();
  });
  it('chữ hiển thị', () => {
    expect(actualText({ attempts: 45, correctRate: 0.32 })).toBe('32% đúng · 45 lượt');
    expect(actualText({ attempts: 0, correctRate: null })).toBe('Chưa có lượt làm');
    expect(mismatchText({ difficulty: 'EASY', actualDifficulty: 'HARD', mismatch: true })).toBe('Gắn Dễ nhưng thực tế Khó');
    expect(mismatchText({ difficulty: 'EASY', actualDifficulty: 'EASY', mismatch: false })).toBeNull();
    expect(mismatchText({ difficulty: 'EASY', actualDifficulty: null, mismatch: false })).toBeNull();
    expect(shortText('a  b\nc')).toBe('a b c');
    expect(shortText('x'.repeat(200), 10)).toHaveLength(10);
  });
  it('parse nhãn tiếng Việt / tiếng Anh', () => {
    expect(parseDifficulty('Trung bình')).toBe('MEDIUM');
    expect(parseDifficulty('de')).toBe('EASY');
    expect(parseDifficulty('KHÓ')).toBe('HARD');
    expect(parseDifficulty('x')).toBeNull();
    expect(parseType('Chọn nhiều')).toBe('MULTIPLE');
    expect(parseType('Đúng–Sai')).toBe('TRUE_FALSE');
    expect(parseType('Điền ngắn')).toBe('SHORT');
    expect(parseType('single')).toBe('SINGLE');
  });
});

describe('bản nháp hộp Soạn câu hỏi', () => {
  it('câu chọn nhiều → content (đặt lại chữ cái theo thứ tự, đáp án sắp xếp)', () => {
    const d = { ...emptyDraft('Mạng', 'HARD'), type: 'MULTIPLE' as const, question: ' Chọn? ', options: ['TCP', 'IP', 'UDP'], correct: [2, 0], points: '1,5' };
    const r = draftToContent(d);
    expect(r.errors).toEqual([]);
    expect(r.content).toEqual({ type: 'MULTIPLE', question: 'Chọn?', options: ['A. TCP', 'B. IP', 'C. UDP'], correctAnswer: 'AC', points: 1.5 });
  });
  it('lỗi dễ hiểu', () => {
    const r = draftToContent({ ...emptyDraft(''), options: ['a', ''], correct: [] });
    expect(r.content).toBeNull();
    expect(r.errors).toContain('Chưa nhập chủ đề.');
    expect(r.errors).toContain('Có phương án đang để trống.');
    expect(r.errors).toContain('Chưa đánh dấu đáp án đúng.');
    const r2 = draftToContent({ ...emptyDraft('T'), question: '', options: ['a', 'b'], correct: [0] });
    expect(r2.errors).toEqual(['Chưa nhập nội dung câu hỏi.']);
    expect(draftToContent({ ...emptyDraft('T'), question: 'q', type: 'SHORT', shortAnswers: [' '] }).errors).toEqual(['Chưa nhập đáp án chấp nhận.']);
    expect(draftToContent({ ...emptyDraft('T'), question: 'q', options: ['a', 'b'], points: '0' }).errors[0]).toContain('Điểm');
  });
  it('Đúng/Sai và trả lời ngắn; khứ hồi content ↔ nháp', () => {
    const tf = draftToContent({ ...emptyDraft('T'), type: 'TRUE_FALSE', question: 'q', tf: 'B' });
    expect(tf.content).toEqual({ type: 'TRUE_FALSE', question: 'q', correctAnswer: 'B', points: 1 });
    const sh = draftToContent({ ...emptyDraft('T'), type: 'SHORT', question: 'q', shortAnswers: ['443', ' cổng 443 ', ''], points: '' });
    expect(sh.content).toEqual({ type: 'SHORT', question: 'q', correctAnswer: ['443', 'cổng 443'] });
    const back = draftFromQuestion(bq({ content: { type: 'MULTIPLE', question: 'Q', options: ['A. a', 'B. b', 'C. c'], correctAnswer: 'AC', points: 2 } }));
    expect(back.options).toEqual(['a', 'b', 'c']);
    expect(back.correct).toEqual([0, 2]);
    expect(back.points).toBe('2');
    expect(contentToQuestion(bq().content, 7)).toMatchObject({ id: 7, type: 'SINGLE', correctAnswer: 'B' });
  });
});

describe('mẫu Excel', () => {
  it('file mẫu tự nhập lại được (đủ 4 loại câu, không lỗi)', () => {
    const t = templateSheet();
    expect(t.headers).toEqual(['Chủ đề', 'Độ khó', 'Loại', 'Câu hỏi', 'A', 'B', 'C', 'D', 'E', 'F', 'Đáp án', 'Điểm']);
    const rows = parseTemplateRows([t.headers, ...t.rows]);
    expect(rows.map((r) => r.errors)).toEqual([[], [], [], []]);
    expect(rows.map((r) => r.content!.type)).toEqual(['SINGLE', 'MULTIPLE', 'TRUE_FALSE', 'SHORT']);
    expect(rows[0]).toMatchObject({ rowNo: 2, topic: 'Mạng máy tính', difficulty: 'EASY' });
    expect(rows[1].content!.correctAnswer).toBe('AC');
    expect(rows[2].content!.correctAnswer).toBe('A');
    expect(rows[3].content!.correctAnswer).toEqual(['443', 'cổng 443']);
  });
  it('lỗi từng dòng + bỏ dòng trống + cột theo tên tiêu đề', () => {
    const header = ['Câu hỏi', 'Đáp án', 'A', 'B', 'Chủ đề'];
    const idx = headerIndex(header);
    expect(idx[TEMPLATE_HEADERS.indexOf('Câu hỏi')]).toBe(0);
    const rows = parseTemplateRows([header, ['Q1', 'C', 'x', 'y', 'T'], [null, null, null], ['Q2', 'b', 'A. x', 'B. y', '']]);
    expect(rows).toHaveLength(2);
    expect(rows[0].errors[0]).toContain('ngoài các phương án');
    expect(rows[1].errors).toEqual([]);
    expect(rows[1].content).toMatchObject({ options: ['A. x', 'B. y'], correctAnswer: 'B' });
    expect(rows[1].rowNo).toBe(4);
    const bad = parseTemplateRows([H, ['T', 'Siêu khó', 'Chọn 1', 'Q', 'a', '', 'c', null, null, null, 'A', 'x']]);
    expect(bad[0].errors.join(' ')).toContain('Độ khó "Siêu khó"');
    expect(bad[0].errors.join(' ')).toContain('liền nhau');
    expect(bad[0].errors.join(' ')).toContain('Điểm "x"');
    // ô rich text của exceljs
    const rich = parseTemplateRows([H, ['T', 'Dễ', 'Đúng/Sai', { richText: [{ text: 'Trời ' }, { text: 'xanh' }] }, null, null, null, null, null, null, 'Sai', 2]]);
    expect(rich[0].content).toEqual({ type: 'TRUE_FALSE', question: 'Trời xanh', correctAnswer: 'B', points: 2 });
  });
  it('trạng thái nhập: thiếu chủ đề/độ khó (trừ khi có mặc định), trùng trong file', () => {
    const rows = parseTemplateRows([H, ['', '', '', 'Q', 'a', 'b', null, null, null, null, 'A', null], ['T', 'Khó', '', 'q ', 'A. A', 'b', null, null, null, null, 'B', null]]);
    expect(importStatuses(rows, '', null)[0]).toMatchObject({ kind: 'error' });
    const st = importStatuses(rows, 'Chung', 'EASY');
    expect(st[0]).toEqual({ kind: 'ok' });
    expect(st[1]).toEqual({ kind: 'dup', ofRow: 2 });
    expect(contentKey({ type: 'SINGLE', question: 'A  B', options: ['A. X'] })).toBe(contentKey({ type: 'SINGLE', question: 'a b', options: ['A.  x'] }));
  });
  it('xuất cùng mẫu → nhập lại ra đúng nội dung', () => {
    const items = [
      bq(),
      bq({ difficulty: 'HARD', content: { type: 'SHORT', question: 'Cổng?', correctAnswer: ['443', 'https'], points: 0.5 } }),
      bq({ difficulty: 'MEDIUM', content: { type: 'TRUE_FALSE', question: 'Đúng?', correctAnswer: 'B' } }),
    ];
    expect(exportRow(items[0]).slice(0, 4)).toEqual(['Mạng máy tính', 'Dễ', 'Chọn 1', 'Q?']);
    const s = exportSheet(items);
    const back = parseTemplateRows([s.headers, ...s.rows]);
    expect(back.map((r) => r.content)).toEqual([
      { type: 'SINGLE', question: 'Q?', options: ['A. x', 'B. y'], correctAnswer: 'B', points: 1 },
      { type: 'SHORT', question: 'Cổng?', correctAnswer: ['443', 'https'], points: 0.5 },
      { type: 'TRUE_FALSE', question: 'Đúng?', correctAnswer: 'B', points: 1 },
    ]);
    expect(back.map((r) => r.difficulty)).toEqual(['EASY', 'HARD', 'MEDIUM']);
  });
});

describe('nhập từ đề JSON v1.9', () => {
  it('giữ topic / difficulty nếu có; câu lỗi báo theo thứ tự', () => {
    const r = parseJsonImport({ questions: [{ id: 1, question: 'Q', options: ['A. a', 'B. b'], correctAnswer: 'A', topic: 'Mạng', difficulty: 'HARD' }, { id: 2, question: '', correctAnswer: 'A' }] });
    expect(r.error).toBeNull();
    expect(r.rows[0]).toMatchObject({ rowNo: 1, topic: 'Mạng', difficulty: 'HARD', errors: [] });
    expect(r.rows[0].content).toEqual({ type: 'SINGLE', question: 'Q', options: ['A. a', 'B. b'], correctAnswer: 'A' });
    expect(r.rows[1].errors.length).toBeGreaterThan(0);
    expect(parseJsonImport({ foo: 1 }).error).toContain('questions');
  });
  it('chia lô ≤ 500', () => {
    expect(chunk(Array.from({ length: 1201 }, (_, i) => i)).map((c) => c.length)).toEqual([500, 500, 201]);
  });
});

describe('import – câu lỗi vẫn hiện nội dung', () => {
  it('giữ questionText cho câu JSON / Excel không hợp lệ', () => {
    const r = parseJsonImport({ questions: [{ id: 1, question: '  Câu chỉ có 1 phương án ', options: ['A. x'], correctAnswer: 'A' }] });
    expect(r.rows[0].content).toBeNull();
    expect(r.rows[0].questionText).toBe('Câu chỉ có 1 phương án');
    const x = parseTemplateRows([['Chủ đề', 'Độ khó', 'Loại', 'Câu hỏi', 'A', 'B', 'C', 'D', 'E', 'F', 'Đáp án', 'Điểm'], ['Mạng', 'Dễ', 'Chọn 1', 'Câu Excel lỗi', 'x', '', '', '', '', '', 'Z', '']]);
    expect(x[0].content).toBeNull();
    expect(x[0].questionText).toBe('Câu Excel lỗi');
  });
});
