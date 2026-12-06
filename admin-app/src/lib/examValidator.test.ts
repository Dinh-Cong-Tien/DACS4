import { describe, expect, it } from 'vitest';
import sample from '../../samples/exam_sample_5q.json';
import { decodedBase64Size, validateExamData, validateMeta } from './examValidator';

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

describe('validateExamData – v1.9 (loại câu, điểm, ảnh, ngân hàng câu hỏi)', () => {
  it('đề mẫu nâng cao hợp lệ: đủ 4 loại, pickCount', async () => {
    const adv = (await import('../../samples/exam_sample_nang_cao.json')).default;
    const r = validateExamData(adv);
    expect(r.issues).toEqual([]);
    expect(r.questions).toHaveLength(8);
    expect(r.pickCount).toBe(6);
    expect(new Set(r.questions.map((x) => x.type))).toEqual(new Set(['SINGLE', 'MULTIPLE', 'TRUE_FALSE', 'SHORT']));
  });

  it('đề cũ vẫn hợp lệ, không thêm trường mới', () => {
    const r = validateExamData({ questions: [q(1)] });
    expect(r.issues).toEqual([]);
    expect(r.pickCount).toBeNull();
    expect(r.questions[0]).toEqual({ id: 1, question: 'Câu 1', options: ['A. một', 'B. hai', 'C. ba'], correctAnswer: 'B' });
  });

  it('type sai', () => {
    const r = validateExamData({ questions: [q(1, { type: 'ESSAY' })] });
    expect(r.issues[0].message).toContain('SINGLE, MULTIPLE, TRUE_FALSE hoặc SHORT');
    expect(validateExamData({ questions: [q(1, { type: 'single' })] }).issues).toHaveLength(1);
  });

  it('MULTIPLE: ≥ 1 chữ cái không trùng, trong phạm vi; lưu đã sắp xếp', () => {
    const ok = validateExamData({ questions: [q(1, { type: 'MULTIPLE', correctAnswer: 'CA' }), q(2, { type: 'MULTIPLE', correctAnswer: 'B' })] });
    expect(ok.issues).toEqual([]);
    expect(ok.questions[0].correctAnswer).toBe('AC');
    expect(validateExamData({ questions: [q(1, { type: 'MULTIPLE', correctAnswer: 'AA' })] }).issues[0].message).toContain('trùng');
    expect(validateExamData({ questions: [q(1, { type: 'MULTIPLE', correctAnswer: 'AD' })] }).issues[0].message).toContain('ngoài các phương án');
    expect(validateExamData({ questions: [q(1, { type: 'MULTIPLE', correctAnswer: '' })] }).issues).toHaveLength(1);
    expect(validateExamData({ questions: [q(1, { type: 'MULTIPLE', correctAnswer: 'ac' })] }).issues).toHaveLength(1);
    expect(validateExamData({ questions: [q(1, { type: 'MULTIPLE', correctAnswer: ['A'] })] }).issues).toHaveLength(1);
  });

  it('TRUE_FALSE: không cần options, đáp án A/B, phương án tự đặt', () => {
    const r = validateExamData({ questions: [{ id: 1, type: 'TRUE_FALSE', question: 'IPv4 32 bit', correctAnswer: 'A' }] });
    expect(r.issues).toEqual([]);
    expect(r.questions[0].options).toEqual(['A. Đúng', 'B. Sai']);
    expect(validateExamData({ questions: [{ id: 1, type: 'TRUE_FALSE', question: 'x', correctAnswer: 'C' }] }).issues[0].message).toContain('"A" (Đúng)');
    // options sai định dạng bị bỏ qua
    expect(validateExamData({ questions: [{ id: 1, type: 'TRUE_FALSE', question: 'x', options: ['rác'], correctAnswer: 'B' }] }).issues).toEqual([]);
  });

  it('SHORT: chuỗi hoặc mảng 1–10 chuỗi 1–200 ký tự, lưu dạng mảng', () => {
    const s = (ca: unknown) => validateExamData({ questions: [{ id: 1, type: 'SHORT', question: 'Cổng HTTPS?', correctAnswer: ca }] });
    expect(s('443').issues).toEqual([]);
    expect(s('443').questions[0].correctAnswer).toEqual(['443']);
    expect(s('443').questions[0].options).toBeUndefined();
    expect(s(['443', 'cổng 443']).questions[0].correctAnswer).toEqual(['443', 'cổng 443']);
    expect(s([]).issues).toHaveLength(1);
    expect(s(Array.from({ length: 11 }, (_, i) => String(i))).issues).toHaveLength(1);
    expect(s(['443', '']).issues).toHaveLength(1);
    expect(s('   ').issues).toHaveLength(1);
    expect(s('x'.repeat(201)).issues[0].message).toContain('1–200');
    expect(s('x'.repeat(200)).issues).toEqual([]);
    expect(s(443).issues).toHaveLength(1);
  });

  it('points 0.25–100', () => {
    expect(validateExamData({ questions: [q(1, { points: 0.25 }), q(2, { points: 100 }), q(3, { points: 2.5 })] }).issues).toEqual([]);
    expect(validateExamData({ questions: [q(1, { points: 0.2 })] }).issues[0].message).toContain('"points"');
    expect(validateExamData({ questions: [q(1, { points: 101 })] }).issues).toHaveLength(1);
    expect(validateExamData({ questions: [q(1, { points: '2' })] }).issues).toHaveLength(1);
    expect(validateExamData({ questions: [q(1, { points: 2 })] }).questions[0].points).toBe(2);
  });

  it('image: PNG/JPEG data URL, ≤ 512 KB sau giải mã', () => {
    const png = 'data:image/png;base64,iVBORw0KGgo=';
    expect(validateExamData({ questions: [q(1, { image: png })] }).issues).toEqual([]);
    expect(validateExamData({ questions: [q(1, { image: 'data:image/jpeg;base64,/9j/4AAQ' })] }).issues).toEqual([]);
    expect(validateExamData({ questions: [q(1, { image: 'data:image/gif;base64,R0lGOD' })] }).issues[0].message).toContain('PNG hoặc JPEG');
    expect(validateExamData({ questions: [q(1, { image: 'http://x/a.png' })] }).issues).toHaveLength(1);
    expect(validateExamData({ questions: [q(1, { image: 'data:image/png;base64,@@@' })] }).issues).toHaveLength(1);
    // 512 KB vừa đủ / vượt
    const exact = 'A'.repeat(699_048); // 524 286 byte
    expect(validateExamData({ questions: [q(1, { image: `data:image/png;base64,${exact}` })] }).issues).toEqual([]);
    const big = 'A'.repeat(699_052); // 524 289 byte
    expect(validateExamData({ questions: [q(1, { image: `data:image/png;base64,${big}` })] }).issues[0].message).toContain('tối đa 512 KB');
  });

  it('decodedBase64Size tính trừ padding', () => {
    expect(decodedBase64Size('QQ==')).toBe(1);
    expect(decodedBase64Size('QUI=')).toBe(2);
    expect(decodedBase64Size('QUJD')).toBe(3);
  });

  it('pickCount: số nguyên 1..số câu', () => {
    const qs = [q(1), q(2), q(3)];
    expect(validateExamData({ pickCount: 2, questions: qs }).pickCount).toBe(2);
    expect(validateExamData({ pickCount: 3, questions: qs }).issues).toEqual([]);
    for (const bad of [0, 4, 1.5, '2', -1]) {
      const r = validateExamData({ pickCount: bad, questions: qs });
      expect(r.issues).toHaveLength(1);
      expect(r.issues[0].index).toBeNull();
      expect(r.issues[0].message).toContain('pickCount');
    }
    expect(validateExamData({ pickCount: null, questions: qs }).issues).toEqual([]);
  });

  it('đề nặng quá 6 MB bị từ chối', () => {
    const img = `data:image/png;base64,${'A'.repeat(600_000)}`; // ~450 KB/ảnh
    const qs = Array.from({ length: 12 }, (_, i) => q(i + 1, { image: img }));
    const r = validateExamData({ questions: qs });
    expect(r.issues.some((i) => i.index === null && i.message.includes('tối đa 6 MB'))).toBe(true);
  });
});

describe('validateExamData – v1.17 (sections, variants, trường ngân hàng)', () => {
  const pool = (n: number) => Array.from({ length: n }, (_, i) => q(i + 1));
  it('sections hợp lệ, kho tới 500 câu, giữ bankId/topic/difficulty', () => {
    const qs = pool(300).map((x, i) => (i === 0 ? { ...x, bankId: 812, topic: 'Mạng', difficulty: 'EASY' } : x));
    const r = validateExamData({
      questions: qs,
      sections: [
        { name: 'Mạng · Dễ', pick: 3, points: 1, questionIds: [1, 2, 3, 4] },
        { name: 'Mạng · Khó', pick: 2, questionIds: [5, 6] },
      ],
      variants: { count: 4, assignment: 'SEAT' },
      source: { type: 'BANK', matrix: [] },
    });
    expect(r.issues).toEqual([]);
    expect(r.sections).toHaveLength(2);
    expect(r.variants).toEqual({ count: 4, assignment: 'SEAT' });
    expect(r.source).toEqual({ type: 'BANK', matrix: [] });
    expect(r.questions[0]).toMatchObject({ bankId: 812, topic: 'Mạng', difficulty: 'EASY' });
  });

  it('không có sections/pickCount → vẫn tối đa 100 câu; có → tối đa 500', () => {
    expect(validateExamData({ questions: pool(101) }).issues.some((i) => i.message.includes('tối đa 100'))).toBe(true);
    expect(validateExamData({ questions: pool(501), pickCount: 5 }).issues.some((i) => i.message.includes('tối đa 500'))).toBe(true);
    expect(validateExamData({ questions: pool(200), pickCount: 101 }).issues.length).toBe(1);
    expect(validateExamData({ questions: pool(200), pickCount: 100 }).issues).toEqual([]);
  });

  it('lỗi sections: dùng cùng pickCount, id lạ, trùng phần, pick sai, Σpick > 100', () => {
    const base = pool(10);
    const msg = (sections: unknown, extra: object = {}) => validateExamData({ questions: pool(200), sections, ...extra }).issues.map((i) => i.message).join(' | ');
    expect(validateExamData({ questions: base, pickCount: 2, sections: [{ name: 'a', pick: 1, questionIds: [1] }] }).issues[0].message).toContain('pickCount');
    expect(msg([{ name: 'a', pick: 1, questionIds: [999] }])).toContain('không có trong');
    expect(msg([{ name: 'a', pick: 1, questionIds: [1] }, { name: 'b', pick: 1, questionIds: [1] }])).toContain('đã thuộc phần 1');
    expect(msg([{ name: 'a', pick: 3, questionIds: [1, 2] }])).toContain('"pick"');
    expect(msg([{ name: '', pick: 1, questionIds: [1] }])).toContain('"name"');
    expect(msg([])).toContain('1 đến 20');
    const ids = Array.from({ length: 101 }, (_, i) => i + 1);
    expect(msg([{ name: 'a', pick: 101, questionIds: ids }])).toContain('Σ pick');
  });

  it('variants sai / difficulty sai', () => {
    expect(validateExamData({ questions: pool(2), variants: { count: 9, assignment: 'SEAT' } }).issues[0].message).toContain('"variants"');
    expect(validateExamData({ questions: pool(2), variants: { count: 2, assignment: 'RANDOM' } }).issues).toHaveLength(1);
    expect(validateExamData({ questions: [q(1, { difficulty: 'SUPER' })] }).issues[0].message).toContain('"difficulty"');
  });
});
