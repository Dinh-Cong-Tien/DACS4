import { describe, expect, it } from 'vitest';
import {
  appendSample,
  areaPath,
  bucketStart,
  isolatedIndices,
  keyStep,
  linePath,
  nearestIndex,
  scaleLinear,
  seriesStats,
  tickLabel,
  timeTicks,
  toChartPoints,
  type ChartPoint,
} from './chart';

const pt = (x: number, cpu = 10, ram = 20, disk = 30): ChartPoint => ({ x, cpu, ram, disk, cpuMax: cpu, ramMax: ram, n: 1 });

describe('bucketStart', () => {
  it('căn về đầu bucket', () => {
    expect(bucketStart(65_000, 30)).toBe(60_000);
    expect(bucketStart(60_000, 30)).toBe(60_000);
    expect(bucketStart(1_799_999, 1800)).toBe(0);
  });
});

describe('toChartPoints', () => {
  it('đổi ISO ra ms, sắp tăng dần, thiếu cpuMax thì lấy cpu', () => {
    const r = toChartPoints([
      { t: '2026-11-11T09:31:00', cpu: 40, ram: 50, disk: 60 },
      { t: '2026-11-11T09:30:00', cpu: 35.5, ram: 60, disk: 45.1, cpuMax: 52, ramMax: 61.2 },
    ]);
    expect(r).toHaveLength(2);
    expect(r[0].x).toBeLessThan(r[1].x);
    expect(r[0].cpuMax).toBe(52);
    expect(r[1].cpuMax).toBe(40);
  });
  it('bỏ điểm thời gian hỏng', () => {
    expect(toChartPoints([{ t: 'abc', cpu: 1, ram: 1, disk: 1 }])).toEqual([]);
  });
});

describe('appendSample', () => {
  it('cùng bucket → cộng dồn trung bình và đỉnh', () => {
    const p = [pt(60_000, 10, 20, 30)];
    const r = appendSample(p, { ms: 70_000, cpu: 30, ram: 40, disk: 30 }, 30, 3_600_000);
    expect(r).toHaveLength(1);
    expect(r[0].cpu).toBe(20);
    expect(r[0].ram).toBe(30);
    expect(r[0].cpuMax).toBe(30);
    expect(r[0].n).toBe(2);
    expect(p[0].cpu).toBe(10); // không sửa mảng gốc
  });
  it('bucket mới → thêm điểm, bỏ điểm ra ngoài cửa sổ', () => {
    const p = [pt(0), pt(30_000)];
    const r = appendSample(p, { ms: 95_000, cpu: 50, ram: 50, disk: 50 }, 30, 60_000);
    expect(r.map((x) => x.x)).toEqual([90_000]);
  });
  it('mẫu đến muộn (trước điểm cuối) bị bỏ', () => {
    const p = [pt(90_000)];
    expect(appendSample(p, { ms: 10_000, cpu: 1, ram: 1, disk: 1 }, 30, 3_600_000)).toBe(p);
  });
});

describe('scaleLinear', () => {
  it('ánh xạ tuyến tính và đảo chiều trục Y', () => {
    const y = scaleLinear(0, 100, 200, 0);
    expect(y(0)).toBe(200);
    expect(y(100)).toBe(0);
    expect(y(25)).toBe(150);
  });
  it('miền rỗng → giữa khoảng', () => {
    expect(scaleLinear(5, 5, 0, 10)(5)).toBe(5);
  });
});

describe('linePath / areaPath', () => {
  const sx = (v: number) => v / 1000;
  const sy = (v: number) => 100 - v;
  it('ngắt nét khi khoảng trống > 2,5 bucket', () => {
    const d = linePath([pt(0), pt(30_000), pt(60_000), pt(300_000)], 'cpu', sx, sy, 30);
    expect(d.match(/M/g)).toHaveLength(2);
    expect(d.startsWith('M0.0,90.0L30.0,90.0L60.0,90.0M300.0,90.0')).toBe(true);
  });
  it('vùng tô khép về đáy theo từng đoạn', () => {
    const d = areaPath([pt(0), pt(30_000), pt(300_000)], 'ram', sx, sy, 30, 100);
    expect(d.match(/Z/g)).toHaveLength(2);
    expect(d).toContain('L30.0,100L0.0,100Z');
  });
});

describe('nearestIndex', () => {
  const ps = [{ x: 0 }, { x: 10 }, { x: 20 }, { x: 40 }];
  it('chọn điểm gần nhất', () => {
    expect(nearestIndex(ps, -5)).toBe(0);
    expect(nearestIndex(ps, 14)).toBe(1);
    expect(nearestIndex(ps, 16)).toBe(2);
    expect(nearestIndex(ps, 31)).toBe(3);
    expect(nearestIndex(ps, 999)).toBe(3);
  });
  it('mảng rỗng → -1', () => {
    expect(nearestIndex([], 5)).toBe(-1);
  });
});

describe('timeTicks', () => {
  it('1 giờ, tối đa 4 mốc → bước 15 phút, mốc tròn', () => {
    const start = new Date(2026, 10, 11, 9, 7).getTime();
    const ticks = timeTicks(start, start + 3_600_000, 4);
    expect(ticks.length).toBeLessThanOrEqual(4);
    expect(ticks.length).toBeGreaterThanOrEqual(3);
    for (const t of ticks) expect(new Date(t).getMinutes() % 15).toBe(0);
    expect(new Date(ticks[0]).getMinutes()).toBe(15);
  });
  it('7 ngày → mốc theo ngày', () => {
    const start = new Date(2026, 10, 4, 13, 0).getTime();
    const ticks = timeTicks(start, start + 7 * 86_400_000, 8);
    expect(ticks.length).toBe(7);
    for (const t of ticks) expect(new Date(t).getHours()).toBe(0);
  });
  it('khoảng không hợp lệ → rỗng', () => {
    expect(timeTicks(10, 5)).toEqual([]);
  });
});

describe('seriesStats', () => {
  it('trung bình và đỉnh (dùng cpuMax)', () => {
    const ps = [pt(0, 10), { ...pt(1, 30), cpuMax: 80 }];
    expect(seriesStats(ps, 'cpu')).toEqual({ avg: 20, max: 80 });
    expect(seriesStats([], 'ram')).toEqual({ avg: null, max: null });
  });
});

describe('giá trị null từ Server', () => {
  it('null → NaN, nét ngắt tại đó, thống kê bỏ qua', () => {
    const ps = toChartPoints([
      { t: '2026-11-11T09:30:00', cpu: 10, ram: null, disk: 50 },
      { t: '2026-11-11T09:30:30.123456', cpu: null, ram: 40, disk: 50 },
      { t: '2026-11-11T09:31:00', cpu: 30, ram: 60, disk: 50, cpuMax: null },
      { t: '2026-11-11T09:31:30', cpu: null, ram: null, disk: null },
    ]);
    expect(ps).toHaveLength(3);
    expect(Number.isNaN(ps[0].ram)).toBe(true);
    expect(ps[2].cpuMax).toBe(30);
    const sx = (v: number) => (v - ps[0].x) / 1000;
    const d = linePath(ps, 'cpu', sx, (v) => v, 30);
    expect(d.match(/M/g)).toHaveLength(2);
    expect(d).not.toContain('NaN');
    expect(areaPath(ps, 'ram', sx, (v) => v, 30, 0)).not.toContain('NaN');
    expect(seriesStats(ps, 'cpu')).toEqual({ avg: 20, max: 30 });
    expect(seriesStats([ps[1]], 'cpu')).toEqual({ avg: null, max: null });
  });
  it('cộng dồn realtime vào bucket thiếu giá trị', () => {
    const p = [{ ...pt(60_000), ram: NaN, ramMax: NaN }];
    const r = appendSample(p, { ms: 61_000, cpu: 30, ram: 70, disk: 30 }, 30, 3_600_000);
    expect(r[0].ram).toBe(70);
    expect(r[0].ramMax).toBe(70);
    expect(r[0].cpu).toBe(20);
  });
});

describe('tickLabel', () => {
  it('7 ngày → dd/MM; nửa đêm ở khung 24h → dd/MM thay vì 00:00', () => {
    const midnight = new Date(2026, 10, 11, 0, 0).getTime();
    const noon = new Date(2026, 10, 11, 12, 30).getTime();
    expect(tickLabel(noon, '7d')).toBe('11/11');
    expect(tickLabel(noon, '24h')).toBe('12:30');
    expect(tickLabel(midnight, '24h')).toBe('11/11');
    expect(tickLabel(midnight, '6h')).toBe('11/11');
  });
});

describe('isolatedIndices', () => {
  it('điểm đơn giữa 2 khoảng trống, điểm duy nhất và điểm kẹp giữa 2 null đều là điểm lẻ', () => {
    const ps = [pt(0), pt(30_000), pt(300_000), pt(600_000), { ...pt(630_000), cpu: NaN }, pt(660_000), { ...pt(690_000), cpu: NaN }];
    expect(isolatedIndices(ps, 'cpu', 30)).toEqual([2, 3, 5]);
    expect(isolatedIndices([pt(0)], 'cpu', 30)).toEqual([0]);
    expect(isolatedIndices([], 'cpu', 30)).toEqual([]);
  });
});

describe('keyStep', () => {
  it('di chuyển con trỏ bằng bàn phím, kẹp trong biên', () => {
    expect(keyStep('ArrowLeft', null, 5)).toBe(4);
    expect(keyStep('ArrowLeft', 0, 5)).toBe(0);
    expect(keyStep('ArrowRight', 4, 5)).toBe(4);
    expect(keyStep('ArrowRight', 1, 5)).toBe(2);
    expect(keyStep('PageUp', 4, 50)).toBe(0);
    expect(keyStep('PageDown', 4, 50)).toBe(14);
    expect(keyStep('Home', 3, 5)).toBe(0);
    expect(keyStep('End', 0, 5)).toBe(4);
    expect(keyStep('ArrowLeft', null, 0)).toBeNull();
  });
});
