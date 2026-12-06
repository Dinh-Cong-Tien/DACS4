import { describe, expect, it } from 'vitest';
import type { AppUsageSegment, TimelineEvent } from '../api/types';
import {
  APP_PALETTE,
  OTHER_APP_COLOR,
  appSegments,
  buildLegend,
  buildTimelineBar,
  eventLabel,
  eventTone,
  idleIntervals,
  parseTs,
  segmentBox,
  timeTicks,
} from './timeline';

const T = (hm: string) => `2026-11-29T${hm}:00`;
const ms = (hm: string) => parseTs(T(hm));
const app = (process: string, a: string, b: string, title: string | null = null): AppUsageSegment => ({
  process,
  title,
  startedAt: T(a),
  endedAt: T(b),
  seconds: (ms(b) - ms(a)) / 1000,
});
const ev = (type: TimelineEvent['type'], at: string, severity: TimelineEvent['severity'] = 'INFO'): TimelineEvent => ({ type, severity, detail: null, at: T(at) });

describe('appSegments', () => {
  it('cắt theo khoảng, sắp xếp, bỏ phần chồng', () => {
    const s = appSegments([app('chrome.exe', '08:10', '08:30'), app('Code.exe', '06:50', '08:15')], ms('07:00'), ms('08:20'));
    expect(s.map((x) => [x.process, x.start, x.end])).toEqual([
      ['Code.exe', ms('07:00'), ms('08:15')],
      ['chrome.exe', ms('08:15'), ms('08:20')],
    ]);
  });
  it('gộp đoạn cùng ứng dụng cách nhau ≤ 10 s, không gộp khi cách xa', () => {
    const a = app('Code.exe', '07:00', '07:10');
    const b = { ...app('code.exe', '07:10', '07:20'), startedAt: '2026-11-29T07:10:05' };
    const c = app('Code.exe', '07:30', '07:40');
    const s = appSegments([a, b, c], ms('07:00'), ms('08:00'));
    expect(s).toHaveLength(2);
    expect(s[0].end).toBe(ms('07:20'));
  });
});

describe('idleIntervals', () => {
  it('START→END, START mở tới OFFLINE, START cuối mở tới to', () => {
    const r = idleIntervals(
      [ev('IDLE_START', '07:10'), ev('IDLE_END', '07:20'), ev('IDLE_START', '07:40'), ev('OFFLINE', '07:50'), ev('ONLINE', '08:00'), ev('IDLE_START', '08:30')],
      ms('07:00'),
      ms('09:00'),
    );
    expect(r).toEqual([
      [ms('07:10'), ms('07:20')],
      [ms('07:40'), ms('07:50')],
      [ms('08:30'), ms('09:00')],
    ]);
  });
  it('IDLE_END đầu tiên không có START → rảnh từ đầu khoảng', () => {
    expect(idleIntervals([ev('IDLE_END', '07:15')], ms('07:00'), ms('08:00'))).toEqual([[ms('07:00'), ms('07:15')]]);
  });
  it('IDLE_END lẻ sau khi máy kết nối lại không kéo về đầu khoảng', () => {
    expect(idleIntervals([ev('ONLINE', '07:30'), ev('IDLE_END', '07:40')], ms('07:00'), ms('08:00'))).toEqual([]);
  });
});

describe('buildTimelineBar', () => {
  const tl = {
    from: T('07:00'),
    to: T('09:00'),
    apps: [app('Code.exe', '07:00', '08:00'), app('chrome.exe', '08:00', '08:30')],
    events: [ev('IDLE_START', '07:20'), ev('IDLE_END', '07:30')],
  };
  it('đoạn rảnh đè lên ứng dụng, chỗ không dữ liệu để trống', () => {
    const b = buildTimelineBar(tl, ms('12:00'));
    expect(b.segments.map((s) => [s.kind, s.process ?? '-', s.start, s.end])).toEqual([
      ['app', 'Code.exe', ms('07:00'), ms('07:20')],
      ['idle', '-', ms('07:20'), ms('07:30')],
      ['app', 'Code.exe', ms('07:30'), ms('08:00')],
      ['app', 'chrome.exe', ms('08:00'), ms('08:30')],
    ]);
    expect(b.to).toBe(ms('09:00'));
  });
  it('`to` không vượt quá bây giờ', () => {
    const b = buildTimelineBar(tl, ms('08:10'));
    expect(b.to).toBe(ms('08:10'));
    expect(b.segments[b.segments.length - 1].end).toBe(ms('08:10'));
  });
  it('from lỗi → thanh rỗng', () => {
    expect(buildTimelineBar({ ...tl, from: 'x' }, 5).segments).toEqual([]);
  });
  it('segmentBox tính phần trăm', () => {
    expect(segmentBox({ start: ms('07:30'), end: ms('08:00') }, { from: ms('07:00'), to: ms('09:00') })).toEqual({ left: 25, width: 25 });
    expect(segmentBox({ start: 1, end: 2 }, { from: 5, to: 5 })).toEqual({ left: 0, width: 0 });
  });
});

describe('buildLegend', () => {
  it('xếp theo thời gian, gộp phần ngoài top thành "Khác", tách thời gian rảnh', () => {
    const b = buildTimelineBar(
      {
        from: T('07:00'),
        to: T('10:00'),
        apps: [app('chrome.exe', '07:00', '07:10'), app('Code.exe', '07:10', '08:00'), app('Zalo.exe', '08:00', '08:05')],
        events: [ev('IDLE_START', '08:05'), ev('IDLE_END', '08:15')],
      },
      ms('12:00'),
    );
    const l = buildLegend(b.segments, 2);
    expect(l.items.map((i) => [i.name, i.seconds])).toEqual([
      ['VS Code', 3000],
      ['Chrome', 600],
      ['Khác', 300],
    ]);
    expect(l.items[0].color).toBe(APP_PALETTE[0]);
    expect(l.colorOf('CODE.EXE')).toBe(APP_PALETTE[0]);
    expect(l.colorOf('Zalo.exe')).toBe(OTHER_APP_COLOR);
    expect(l.idleSeconds).toBe(600);
  });
});

describe('timeTicks', () => {
  it('bước tròn theo giờ, không quá số vạch tối đa', () => {
    const t = timeTicks(ms('07:10'), ms('09:30'), 8);
    expect(t[0]).toBe(ms('07:30'));
    expect(t.length).toBeLessThanOrEqual(8);
    expect(t[t.length - 1]).toBe(ms('09:30'));
    expect(timeTicks(5, 5)).toEqual([]);
  });
});

describe('sự kiện', () => {
  it('màu theo mức, nhãn theo loại', () => {
    expect(eventTone({ type: 'USB_IN', severity: 'CRIT' })).toBe('crit');
    expect(eventTone({ type: 'USB_IN', severity: 'WARN' })).toBe('warn');
    expect(eventTone({ type: 'ONLINE', severity: 'INFO' })).toBe('ok');
    expect(eventTone({ type: 'LẠ', severity: 'INFO' })).toBe('muted');
    expect(eventLabel('USB_IN')).toBe('Cắm thiết bị USB');
    expect(eventLabel('LẠ')).toBe('LẠ');
  });
});

describe('buildTimelineBar – thu khung "Hôm nay" về lúc có hoạt động', () => {
  const day = '2026-11-29T00:00:00';
  const tl = (events: { type: string; severity: string; at: string }[], apps: { process: string; title: string | null; startedAt: string; endedAt: string; seconds: number }[]) =>
    ({ from: day, to: "2026-11-29T16:30:00", events: events.map((e) => ({ detail: null, ...e })), apps }) as unknown as Parameters<typeof buildTimelineBar>[0];

  it('không thu khung: giữ từ 00:00', () => {
    const bar = buildTimelineBar(tl([{ type: 'ONLINE', severity: 'INFO', at: '2026-11-29T16:20:00' }], []), new Date('2026-11-29T16:30:00').getTime());
    expect(bar.from).toBe(new Date(day).getTime());
  });

  it('thu khung: bắt đầu 5 phút trước hoạt động đầu tiên, khung tối thiểu 15 phút', () => {
    const now = new Date('2026-11-29T16:30:00').getTime();
    const bar = buildTimelineBar(
      tl([{ type: 'ONLINE', severity: 'INFO', at: '2026-11-29T16:26:00' }], [{ process: 'Code.exe', title: null, startedAt: '2026-11-29T16:27:00', endedAt: '2026-11-29T16:29:00', seconds: 120 }]),
      now,
      true,
    );
    expect(bar.to).toBe(now);
    expect(bar.to - bar.from).toBe(15 * 60_000); // 16:21 → 16:30 ngắn hơn 15 phút → mở rộng 16:15
  });

  it('thu khung: buổi sáng dài → bắt đầu 5 phút trước hoạt động đầu tiên', () => {
    const now = new Date('2026-11-29T11:00:00').getTime();
    const bar = buildTimelineBar(tl([{ type: 'ONLINE', severity: 'INFO', at: '2026-11-29T07:30:00' }], []), now, true);
    expect(bar.from).toBe(new Date('2026-11-29T07:25:00').getTime());
  });

  it('không có hoạt động → giữ nguyên khung', () => {
    const now = new Date('2026-11-29T16:30:00').getTime();
    expect(buildTimelineBar(tl([], []), now, true).from).toBe(new Date(day).getTime());
  });
});
