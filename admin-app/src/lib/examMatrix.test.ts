import { describe, expect, it } from 'vitest';
import {
  assignVariants,
  examModeOf,
  groupByVariant,
  localAvailable,
  matrixPoints,
  matrixRowName,
  quickRows,
  seatVariantIndex,
  validateMatrix,
  variantCode,
  variantCodes,
  variantColor,
  variantGap,
  variantGapWarn,
  type MatrixDraftRow,
} from './examMatrix';

let k = 0;
const row = (topic: string, difficulty: MatrixDraftRow['difficulty'], count = '2', points = ''): MatrixDraftRow => ({ key: ++k, topic, difficulty, count, points });

describe('validateMatrix', () => {
  it('ma trận hợp lệ → thân gửi Server', () => {
    const v = validateMatrix([row('Mạng', 'EASY', '3', '1'), row('Mạng', 'HARD', '2'), row('HĐH', null, '1', '0,5')]);
    expect(v.ok).toBe(true);
    expect(v.totalQuestions).toBe(6);
    expect(v.matrix).toEqual([
      { topic: 'Mạng', difficulty: 'EASY', count: 3, points: 1 },
      { topic: 'Mạng', difficulty: 'HARD', count: 2 },
      { topic: 'HĐH', difficulty: null, count: 1, points: 0.5 },
    ]);
  });

  it('chồng phạm vi: trùng hẳn, hoặc một dòng "mọi độ khó" (không phân biệt hoa thường)', () => {
    expect(validateMatrix([row('Mạng', 'EASY'), row('mạng ', 'EASY')]).rowErrors[1]).toBe('Dòng 2 trùng phạm vi với dòng 1');
    expect(validateMatrix([row('Mạng', 'EASY'), row('Mạng', null)]).rowErrors[1]).toBe('Dòng 2 trùng phạm vi với dòng 1');
    expect(validateMatrix([row('Mạng', null), row('HĐH', null), row('Mạng', 'HARD')]).rowErrors[2]).toBe('Dòng 3 trùng phạm vi với dòng 1');
    expect(validateMatrix([row('Mạng', 'EASY'), row('Mạng', 'HARD')]).ok).toBe(true);
  });

  it('số câu, điểm, chủ đề, số dòng, tổng ≤ 100', () => {
    const v = validateMatrix([row('', 'EASY'), row('A', 'EASY', '0'), row('B', 'EASY', '1.5'), row('C', 'EASY', '1', '0,1')]);
    expect(v.rowErrors[0]).toContain('chủ đề');
    expect(v.rowErrors[1]).toContain('Số câu');
    expect(v.rowErrors[2]).toContain('Số câu');
    expect(v.rowErrors[3]).toContain('Điểm/câu');
    expect(v.ok).toBe(false);
    expect(v.matrix).toEqual([]);
    expect(validateMatrix([]).errors[0]).toContain('chưa có dòng');
    const many = Array.from({ length: 21 }, (_, i) => row(`T${i}`, null, '1'));
    expect(validateMatrix(many).errors.some((e) => e.includes('20 dòng'))).toBe(true);
    expect(validateMatrix([row('A', null, '60'), row('B', null, '41')]).errors[0]).toContain('tối đa 100');
  });

  it('tên dòng, tổng điểm, kho có, thêm nhanh', () => {
    expect(matrixRowName({ topic: ' Mạng ', difficulty: 'EASY' })).toBe('Mạng · Dễ');
    expect(matrixRowName({ topic: 'Mạng', difficulty: null })).toBe('Mạng · Mọi độ khó');
    expect(matrixPoints([row('A', null, '3', '1'), row('B', null, '2', '2,5')])).toBe(8);
    expect(matrixPoints([row('A', null, '3', '1'), row('B', null, '2')])).toBeNull();
    const topics = [{ topic: 'Mạng máy tính', total: 9, mine: 5, easy: 4, medium: 0, hard: 5 }];
    expect(localAvailable(topics, 'mạng máy tính', null)).toBe(9);
    expect(localAvailable(topics, 'Mạng máy tính', 'HARD')).toBe(5);
    expect(localAvailable(topics, 'Khác', 'EASY')).toBe(0);
    let n = 0;
    expect(quickRows(topics[0], () => ++n).map((r) => r.difficulty)).toEqual(['EASY', 'HARD']);
  });
});

describe('mã đề theo chỗ ngồi (giống Server, contract §3.2)', () => {
  const N = 20;
  const neighbours4 = [
    [0, 1],
    [1, 0],
  ];
  const neighbours8 = [
    [0, 1],
    [1, 0],
    [1, 1],
    [1, -1],
  ];
  it('K = 2..8: trên/dưới/trái/phải luôn khác mã đề; K ≥ 4: cả 8 máy xung quanh (kể cả chéo) khác mã đề', () => {
    for (let K = 2; K <= 8; K++) {
      for (let r = 0; r < N; r++)
        for (let c = 0; c < N; c++) {
          const me = seatVariantIndex(r, c, K);
          expect(me).toBeGreaterThanOrEqual(0);
          expect(me).toBeLessThan(K);
          for (const [dr, dc] of K >= 4 ? neighbours8 : neighbours4) {
            const r2 = r + dr;
            const c2 = c + dc;
            if (r2 < 0 || r2 >= N || c2 < 0 || c2 >= N) continue;
            expect(seatVariantIndex(r2, c2, K)).not.toBe(me);
          }
        }
    }
  });

  it('công thức cụ thể', () => {
    expect(seatVariantIndex(0, 0, 4)).toBe(0);
    expect(seatVariantIndex(1, 0, 4)).toBe(2);
    expect(seatVariantIndex(1, 3, 4)).toBe(1);
    expect(seatVariantIndex(1, 1, 2)).toBe(0);
    expect(seatVariantIndex(2, 1, 3)).toBe(2);
    expect(variantCode(0)).toBe(101);
    expect(variantCodes(3)).toEqual([101, 102, 103]);
  });

  it('máy chưa xếp chỗ: mã đang ít máy nhất (hòa → mã nhỏ), theo thứ tự computerId', () => {
    const m = assignVariants(
      [
        { id: 1, seatRow: 0, seatCol: 0 }, // 101
        { id: 2, seatRow: 0, seatCol: 1 }, // 102
        { id: 3, seatRow: 0, seatCol: 2 }, // 101
        { id: 9, seatRow: null, seatCol: null },
        { id: 7 },
        { id: 8 },
      ],
      2,
    );
    expect(m.get(1)).toBe(101);
    expect(m.get(2)).toBe(102);
    expect(m.get(3)).toBe(101);
    // dùng: 101=2, 102=1 → id 7 → 102; rồi hòa 2-2 → id 8 → 101; 101=3,102=2 → id 9 → 102
    expect(m.get(7)).toBe(102);
    expect(m.get(8)).toBe(101);
    expect(m.get(9)).toBe(102);
  });

  it('gom theo mã, màu, chênh điểm, chế độ', () => {
    const g = groupByVariant([{ variantCode: 102 }, { variantCode: 101 }, { variantCode: 102 }], 3);
    expect(g.map((x) => [x.code, x.items.length])).toEqual([
      [101, 1],
      [102, 2],
      [103, 0],
    ]);
    expect(variantColor(101)).not.toBe(variantColor(102));
    expect(variantColor(109)).toBe(variantColor(101));
    expect(variantGap([{ submissions: 5, avgScore: 7 }, { submissions: 4, avgScore: 5.4 }, { submissions: 0, avgScore: 0 }])).toBe(1.6);
    expect(variantGapWarn(1.6)).toBe(true);
    expect(variantGapWarn(1.49)).toBe(false);
    expect(variantGap([{ submissions: 5, avgScore: 7 }])).toBeNull();
    expect(examModeOf({ variants: { count: 2 } })).toBe('VARIANTS');
    expect(examModeOf({ sections: [{}] })).toBe('PER_MACHINE');
    expect(examModeOf({})).toBe('LEGACY');
  });
});
