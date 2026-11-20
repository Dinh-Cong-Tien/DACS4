import { describe, expect, it } from 'vitest';
import type { Computer, RoomLayout } from '../api/types';
import {
  alertOverlayKey,
  autoArrange,
  cpuColor,
  isWatchingBroadcast,
  layoutChanged,
  layoutFromComputers,
  layoutReducer,
  rowLabel,
  seatLabel,
  shortName,
  statusOverlayKey,
  suggestRows,
  validateLayout,
} from './seatLayout';

const pc = (id: number, name: string, extra: Partial<Computer> = {}): Computer => ({
  id,
  computerName: name,
  ipAddress: `10.0.0.${id}`,
  macAddress: '',
  status: 'ONLINE',
  specs: null,
  lastHeartbeat: null,
  latestMetrics: null,
  ...extra,
});

describe('nhãn ô', () => {
  it('hàng A.., cột 1..', () => {
    expect(rowLabel(0)).toBe('A');
    expect(rowLabel(19)).toBe('T');
    expect(seatLabel(1, 2)).toBe('B3');
  });
  it('tên rút gọn', () => {
    expect(shortName('LAB01-PC05')).toBe('PC05');
    expect(shortName('PC7')).toBe('PC7');
  });
});

describe('validateLayout – cùng quy tắc Server', () => {
  const ids = [1, 2, 3];
  it('hợp lệ', () => {
    expect(validateLayout({ rows: 2, cols: 2, seats: [{ computerId: 1, row: 0, col: 0 }, { computerId: 2, row: 1, col: 1 }] }, ids)).toEqual([]);
  });
  it('rows/cols ngoài 1..20', () => {
    expect(validateLayout({ rows: 0, cols: 21, seats: [] }, ids)).toHaveLength(2);
  });
  it('ngoài lưới, trùng ô, trùng máy, máy phòng khác', () => {
    const errs = validateLayout(
      {
        rows: 2,
        cols: 2,
        seats: [
          { computerId: 1, row: 2, col: 0 },
          { computerId: 2, row: 0, col: 0 },
          { computerId: 3, row: 0, col: 0 },
          { computerId: 2, row: 1, col: 1 },
          { computerId: 99, row: 1, col: 0 },
        ],
      },
      ids,
    );
    expect(errs.some((e) => e.includes('ngoài lưới'))).toBe(true);
    expect(errs.some((e) => e.includes('A1'))).toBe(true);
    expect(errs.some((e) => e.includes('nhiều ô'))).toBe(true);
    expect(errs.some((e) => e.includes('không thuộc phòng'))).toBe(true);
  });
});

describe('autoArrange – tự xếp theo tên (so số tự nhiên)', () => {
  it('PC2 trước PC10, lần lượt từng hàng', () => {
    const seats = autoArrange([pc(1, 'PC10'), pc(2, 'PC2'), pc(3, 'PC1'), pc(4, 'PC3')], 2, 3);
    expect(seats).toEqual([
      { computerId: 3, row: 0, col: 0 },
      { computerId: 2, row: 0, col: 1 },
      { computerId: 4, row: 0, col: 2 },
      { computerId: 1, row: 1, col: 0 },
    ]);
  });
  it('lưới nhỏ hơn số máy → máy dư không có chỗ; gợi ý số hàng', () => {
    expect(autoArrange([pc(1, 'A'), pc(2, 'B'), pc(3, 'C')], 1, 2)).toHaveLength(2);
    expect(suggestRows(41, 8)).toBe(6);
    expect(suggestRows(500, 8)).toBe(20);
  });
});

describe('layoutReducer – kéo thả', () => {
  const base: RoomLayout = { rows: 2, cols: 2, seats: [{ computerId: 1, row: 0, col: 0 }, { computerId: 2, row: 0, col: 1 }] };
  it('thả vào ô trống: chuyển chỗ', () => {
    const s = layoutReducer(base, { type: 'place', computerId: 1, row: 1, col: 1 });
    expect(s.seats).toContainEqual({ computerId: 1, row: 1, col: 1 });
    expect(s.seats).toHaveLength(2);
  });
  it('thả vào ô có máy: đổi chỗ 2 máy', () => {
    const s = layoutReducer(base, { type: 'place', computerId: 1, row: 0, col: 1 });
    expect(s.seats).toContainEqual({ computerId: 1, row: 0, col: 1 });
    expect(s.seats).toContainEqual({ computerId: 2, row: 0, col: 0 });
  });
  it('từ khay thả vào ô có máy: máy cũ về khay', () => {
    const s = layoutReducer(base, { type: 'place', computerId: 3, row: 0, col: 0 });
    expect(s.seats).toContainEqual({ computerId: 3, row: 0, col: 0 });
    expect(s.seats.some((x) => x.computerId === 1)).toBe(false);
  });
  it('thả ngoài lưới / cùng chỗ → không đổi (cùng tham chiếu)', () => {
    expect(layoutReducer(base, { type: 'place', computerId: 1, row: 5, col: 0 })).toBe(base);
    expect(layoutReducer(base, { type: 'place', computerId: 1, row: 0, col: 0 })).toBe(base);
  });
  it('về khay', () => {
    expect(layoutReducer(base, { type: 'unplace', computerId: 2 }).seats).toEqual([{ computerId: 1, row: 0, col: 0 }]);
  });
  it('thu nhỏ lưới: máy ngoài lưới về khay; kẹp 1..20', () => {
    const s = layoutReducer(base, { type: 'resize', rows: 2, cols: 1 });
    expect(s.cols).toBe(1);
    expect(s.seats).toEqual([{ computerId: 1, row: 0, col: 0 }]);
    const big = layoutReducer(base, { type: 'resize', rows: 99, cols: 0 });
    expect(big.rows).toBe(20);
    expect(big.cols).toBe(1);
  });
  it('auto / clear / reset + layoutChanged', () => {
    const a = layoutReducer(base, { type: 'auto', computers: [pc(2, 'PC1'), pc(1, 'PC2')] });
    expect(a.seats[0]).toEqual({ computerId: 2, row: 0, col: 0 });
    expect(layoutChanged(a, base)).toBe(true);
    expect(layoutReducer(base, { type: 'clear' }).seats).toEqual([]);
    expect(layoutChanged(layoutReducer(a, { type: 'reset', layout: base }), base)).toBe(false);
  });
});

describe('layoutFromComputers – dự phòng khi Server chưa có /layout', () => {
  it('lấy seatRow/seatCol, mặc định 5×8', () => {
    const l = layoutFromComputers(undefined, undefined, [pc(1, 'A', { seatRow: 1, seatCol: 2 }), pc(2, 'B')]);
    expect(l).toEqual({ rows: 5, cols: 8, seats: [{ computerId: 1, row: 1, col: 2 }] });
  });
});

describe('lớp phủ', () => {
  const hue = (s: string | null) => Number(/hsl\((\d+)/.exec(s!)![1]);
  it('CPU: xanh → vàng → đỏ, ≥ 90% đỏ', () => {
    expect(cpuColor(null)).toBeNull();
    expect(hue(cpuColor(0))).toBeGreaterThan(120);
    expect(hue(cpuColor(50))).toBeGreaterThan(40);
    expect(hue(cpuColor(50))).toBeLessThan(60);
    expect(hue(cpuColor(89))).toBeLessThan(15);
    expect(cpuColor(90)).toBe(cpuColor(100));
  });
  it('trạng thái: đang xem màn hình chiếu chỉ khi ONLINE', () => {
    expect(statusOverlayKey('ONLINE', true)).toBe('WATCHING');
    expect(statusOverlayKey('LOCKED', true)).toBe('LOCKED');
    expect(statusOverlayKey('ONLINE', false)).toBe('ONLINE');
  });
  it('cảnh báo ưu tiên hơn chặn ứng dụng', () => {
    expect(alertOverlayKey(true, true)).toBe('alert');
    expect(alertOverlayKey(false, true)).toBe('blocked');
    expect(alertOverlayKey(false, false)).toBe('none');
  });
  it('isWatchingBroadcast: đúng phòng, trong computerIds, không phải máy nguồn', () => {
    const ev = { active: true, roomId: 1, computerIds: null, sourceComputerId: 5 };
    expect(isWatchingBroadcast(ev, 1, 3)).toBe(true);
    expect(isWatchingBroadcast(ev, 1, 5)).toBe(false);
    expect(isWatchingBroadcast(ev, 2, 3)).toBe(false);
    expect(isWatchingBroadcast({ ...ev, computerIds: [7] }, 1, 3)).toBe(false);
    expect(isWatchingBroadcast(null, 1, 3)).toBe(false);
  });
});
