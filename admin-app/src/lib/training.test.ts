import { describe, expect, it } from 'vitest';
import { countSince, filterTraining, listPathFor, mergeNewest, parseTrainingTab, teacherOptions, trainingPath } from './training';

describe('parseTrainingTab / đường dẫn', () => {
  it('tab hợp lệ giữ nguyên, còn lại → sessions', () => {
    expect(parseTrainingTab('exams')).toBe('exams');
    expect(parseTrainingTab('workspaces')).toBe('workspaces');
    expect(parseTrainingTab('classes')).toBe('classes');
    expect(parseTrainingTab('sessions')).toBe('sessions');
    expect(parseTrainingTab('x')).toBe('sessions');
    expect(parseTrainingTab(null)).toBe('sessions');
  });
  it('ADMIN quay lại Giám sát đào tạo, giảng viên về trang danh sách', () => {
    expect(trainingPath('exams')).toBe('/training?tab=exams');
    expect(listPathFor('classes', true)).toBe('/training?tab=classes');
    expect(listPathFor('classes', false)).toBe('/classes');
  });
});

describe('mergeNewest', () => {
  it('gộp nhiều phòng, bỏ trùng id, mới nhất trước; thiếu ngày xếp cuối', () => {
    const a = [
      { id: 1, at: '2026-11-01T08:00:00' },
      { id: 2, at: '2026-11-03T08:00:00' },
    ];
    const b = [
      { id: 3, at: '2026-11-02T08:00:00' },
      { id: 2, at: '2026-11-03T08:00:00' },
      { id: 4, at: null },
      { id: 5, at: null },
    ];
    expect(mergeNewest([a, b], (x) => x.at).map((x) => x.id)).toEqual([2, 3, 1, 5, 4]);
  });
  it('cùng thời điểm → id lớn trước', () => {
    const t = '2026-11-01T08:00:00';
    expect(mergeNewest([[{ id: 1, t }, { id: 7, t }]], (x) => x.t).map((x) => x.id)).toEqual([7, 1]);
  });
});

describe('filterTraining', () => {
  const rows = [
    { id: 1, room: 1, by: 'gv1' },
    { id: 2, room: 2, by: 'gv2' },
    { id: 3, room: null, by: 'gv1' },
    { id: 4, room: 2, by: null },
  ];
  const ids = (f: { roomId: number | null; teacher: string | null }) =>
    filterTraining(rows, f, (x) => x.room, (x) => x.by).map((x) => x.id);
  it('không lọc → giữ nguyên', () => expect(ids({ roomId: null, teacher: null })).toEqual([1, 2, 3, 4]));
  it('lọc phòng – dòng không gắn phòng vẫn giữ', () => expect(ids({ roomId: 2, teacher: null })).toEqual([2, 3, 4]));
  it('lọc giảng viên', () => expect(ids({ roomId: null, teacher: 'gv1' })).toEqual([1, 3]));
  it('kết hợp', () => expect(ids({ roomId: 1, teacher: 'gv1' })).toEqual([1, 3]));
  it('teacherOf trả danh sách (giảng viên phụ trách phòng)', () => {
    const r = filterTraining([{ id: 9, t: ['a', 'b'] }, { id: 10, t: [] as string[] }], { roomId: null, teacher: 'b' }, () => null, (x) => x.t);
    expect(r.map((x) => x.id)).toEqual([9]);
  });
});

describe('teacherOptions / countSince', () => {
  it('bỏ trùng, bỏ rỗng, sắp xếp', () => {
    expect(teacherOptions(['gv2', null, ' gv1 ', '', 'gv2', undefined])).toEqual(['gv1', 'gv2']);
    expect(teacherOptions(['gv1', 7, { a: 1 }, 0])).toEqual(['gv1']); // id số (createdBy của bài tập) không làm sập
  });
  it('đếm trong N ngày gần nhất', () => {
    const now = Date.parse('2026-12-03T12:00:00');
    const rows = ['2026-12-03T08:00:00', '2026-11-27T13:00:00', '2026-11-25T08:00:00', null, 'xx'];
    expect(countSince(rows, (x) => x, 7, now)).toBe(2);
  });
});
