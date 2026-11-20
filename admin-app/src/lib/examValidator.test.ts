import { describe, expect, it } from 'vitest';
import sample from '../../samples/exam_sample_5q.json';
import { validateExamData, validateMeta } from './examValidator';

const q = (id: number, extra: object = {}) => ({
  id,
  question: `Câu ${id}`,
  options: ['A. một', 'B. hai', 'C. ba'],
  correctAnswer: 'B',
  ...extra,
});

describe('validateExamData', () => {
  it('file mẫu 5 câu hợp lệ', () => {
    const r = validateExamData(sample);
    expect(r.issues).toEqual([]);
    expect(r.questions).toHaveLength(5);
  });

  it('phát hiện trùng id', () => {
    const r = validateExamData({ questions: [q(1), q(2), q(1)] });
    expect(r.issues).toHaveLength(1);
    expect(r.issues[0]).toMatchObject({ index: 3 });
    expect(r.issues[0].message).toContain('Trùng id 1');
  });

  it('đáp án ngoài phạm vi options', () => {
    const r = validateExamData({ questions: [q(1, { correctAnswer: 'D' })] });
    expect(r.issues[0].message).toContain('ngoài các phương án');
  });

  it('đáp án không phải chữ in hoa', () => {
    expect(validateExamData({ questions: [q(1, { correctAnswer: 'b' })] }).issues).toHaveLength(1);
  });

  it('options sai định dạng chữ cái', () => {
    const r = validateExamData({ questions: [q(1, { options: ['A. x', 'C. y'] })] });
    expect(r.issues[0].message).toContain('"B. "');
  });

  it('options quá ít / quá nhiều', () => {
    expect(validateExamData({ questions: [q(1, { options: ['A. x'], correctAnswer: 'A' })] }).issues).toHaveLength(1);
    const seven = ['A. 1', 'B. 2', 'C. 3', 'D. 4', 'E. 5', 'F. 6', 'G. 7'];
    expect(validateExamData({ questions: [q(1, { options: seven })] }).issues.length).toBeGreaterThan(0);
  });

  it('không có câu hỏi / sai cấu trúc gốc', () => {
    expect(validateExamData({ questions: [] }).issues).toHaveLength(1);
    expect(validateExamData({ foo: 1 }).issues[0].index).toBeNull();
  });

  it('quá 100 câu', () => {
    const many = Array.from({ length: 101 }, (_, i) => q(i + 1));
    expect(validateExamData({ questions: many }).issues.some((i) => i.message.includes('tối đa 100'))).toBe(true);
  });
});

describe('validateMeta', () => {
  it('kiểm tra tiêu đề và thời lượng', () => {
    expect(validateMeta({ title: 'Bài 1', durationMinutes: 15 })).toEqual([]);
    expect(validateMeta({ title: ' ', durationMinutes: 15 })).toHaveLength(1);
    expect(validateMeta({ title: 'x', durationMinutes: 0 })).toHaveLength(1);
    expect(validateMeta({ title: 'x', durationMinutes: 301 })).toHaveLength(1);
  });
});
