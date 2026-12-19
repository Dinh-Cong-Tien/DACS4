import { describe, expect, it } from 'vitest';
import type { Computer } from '../api/types';
import { buildAttention } from './attention';
import { DEFAULT_WATCH, UNKNOWN_APP, groupByApp, loadWatchList, parseWatchList, saveWatchList, watchHit, watchHits } from './appWatch';

const pc = (id: number, process: string | null, title: string | null = null, status: Computer['status'] = 'ONLINE') =>
  ({ id, computerName: `PC${id}`, status, activeApp: process ? { process, title } : null }) as unknown as Computer;

describe('watchHit', () => {
  it('khớp tên tiến trình, tên thân thiện và tiêu đề tab trình duyệt (không phân biệt hoa thường / dấu)', () => {
    expect(watchHit({ process: 'Zalo.exe', title: 'Zalo' }, DEFAULT_WATCH)).toBe('Zalo');
    expect(watchHit({ process: 'chrome.exe', title: 'ChatGPT - Google Chrome' }, DEFAULT_WATCH)).toBe('ChatGPT');
    expect(watchHit({ process: 'msedge.exe', title: 'Bài giảng - YouTube' }, DEFAULT_WATCH)).toBe('YouTube');
    expect(watchHit({ process: 'LeagueClient.exe', title: 'Liên Minh Huyền Thoại' }, ['lien minh'])).toBe('lien minh');
  });

  it('ứng dụng học tập bình thường không bị báo', () => {
    expect(watchHit({ process: 'code.exe', title: 'Main.java - Bai1 - Visual Studio Code' }, DEFAULT_WATCH)).toBeNull();
    expect(watchHit({ process: 'chrome.exe', title: 'Tài liệu Java - Google Chrome' }, DEFAULT_WATCH)).toBeNull();
    expect(watchHit(null, DEFAULT_WATCH)).toBeNull();
    expect(watchHit({ process: 'zalo.exe', title: null }, [])).toBeNull();
  });

  it('watchHits bỏ máy ngoại tuyến', () => {
    const hits = watchHits([pc(1, 'zalo.exe'), pc(2, 'zalo.exe', null, 'OFFLINE'), pc(3, 'code.exe')], DEFAULT_WATCH);
    expect([...hits.entries()]).toEqual([[1, 'Zalo']]);
  });
});

describe('parseWatchList / lưu', () => {
  it('tách dấu phẩy + xuống dòng, bỏ trống / trùng (theo dạng không dấu), giữ thứ tự', () => {
    expect(parseWatchList('Zalo, chatgpt\n\nZALO\n  You Tube  ;x\nLiên minh\nlien minh')).toEqual(['Zalo', 'chatgpt', 'You Tube', 'Liên minh']);
  });

  it('chưa lưu → mặc định; lưu rồi đọc lại; dữ liệu hỏng → mặc định', () => {
    const mem = new Map<string, string>();
    const st = { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => void mem.set(k, v) };
    expect(loadWatchList(st)).toEqual([...DEFAULT_WATCH]);
    saveWatchList(['Zalo', 'Steam'], st);
    expect(loadWatchList(st)).toEqual(['Zalo', 'Steam']);
    saveWatchList([], st);
    expect(loadWatchList(st)).toEqual([]);
    mem.set('labmaster.appWatch', '{hỏng');
    expect(loadWatchList(st)).toEqual([...DEFAULT_WATCH]);
  });
});

describe('groupByApp', () => {
  it('gom theo tên thân thiện; nhóm cần để ý đầu, rồi nhóm khác số đông, rồi đông → ít', () => {
    const list = [
      ...Array.from({ length: 20 }, (_, i) => pc(i + 1, 'code.exe')),
      pc(21, 'chrome.exe', 'Tài liệu'),
      pc(22, 'chrome.exe', 'Tài liệu'),
      pc(23, 'zalo.exe'),
      pc(24, null),
      pc(25, 'code.exe', null, 'OFFLINE'),
    ];
    const g = groupByApp(list, watchHits(list, DEFAULT_WATCH));
    expect(g.map((x) => [x.label, x.ids.length, x.watched, x.rare])).toEqual([
      ['Zalo', 1, true, true],
      ['Chrome', 2, false, true],
      ['VS Code', 20, false, false],
      [UNKNOWN_APP, 1, false, false],
    ]);
  });

  it('phòng ít máy / không có nhóm đông → không đánh dấu khác số đông', () => {
    const g = groupByApp([pc(1, 'code.exe'), pc(2, 'chrome.exe')]);
    expect(g.every((x) => !x.rare)).toBe(true);
  });
});

describe('buildAttention – ứng dụng cần để ý', () => {
  it('máy khớp danh sách lên hàng Cần chú ý (mức cảnh báo), chỉ máy thuộc phòng', () => {
    const computers = { 1: pc(1, 'chrome.exe', 'ChatGPT - Google Chrome'), 9: pc(9, 'zalo.exe') };
    const items = buildAttention({
      computers,
      flashing: {},
      violations: [],
      hands: [],
      usb: {},
      resource: [],
      unread: {},
      inSession: false,
      roomIds: new Set([1]),
      apps: new Map([
        [1, 'ChatGPT'],
        [9, 'Zalo'],
      ]),
    });
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({ kind: 'app', tone: 'warn', computerId: 1, title: 'PC1' });
    expect(items[0].detail).toBe('Đang mở ChatGPT – ChatGPT - Google Chrome');
  });
});
