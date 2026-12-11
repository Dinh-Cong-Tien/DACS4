import { describe, expect, it } from 'vitest';
import { chord, chunkUtf16, click, diffEvents, fingerSpeed, fitRect, jpegSize, moveCursor, pickDiffBase, pointerGain, textDiff, toNorm, viewRect, wheelSteps } from './remoteInput';
// test chạy trong Node (vitest) – khai báo tối thiểu, không cần @types/node
declare const Buffer: { from(b: number[] | string): { toString(enc: string): string } };

// JPEG tối giản: SOI, APP0 (16 byte), DQT giả, SOF0 cao 1080 rộng 1920
const jpeg = (w: number, h: number, sof = 0xc0) =>
  Buffer.from([
    0xff, 0xd8,
    0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01, 0x01, 0x00, 0x00, 0x01, 0x00, 0x01, 0x00, 0x00,
    0xff, 0xdb, 0x00, 0x04, 0x00, 0x00,
    0xff, sof, 0x00, 0x11, 0x08, h >> 8, h & 255, w >> 8, w & 255, 0x03, 0, 0, 0, 0, 0, 0, 0, 0, 0,
    0xff, 0xd9,
  ]).toString('base64');

describe('remoteInput', () => {
  it('đọc kích thước từ header JPEG (SOF0 / SOF2), sai định dạng → null', () => {
    expect(jpegSize(jpeg(1920, 1080))).toEqual({ w: 1920, h: 1080 });
    expect(jpegSize(jpeg(1728, 1080, 0xc2))).toEqual({ w: 1728, h: 1080 });
    expect(jpegSize(Buffer.from('not a jpeg').toString('base64'))).toBeNull();
  });

  it('vùng ảnh "contain" và quy đổi điểm chạm → 0..1 (kẹp biên)', () => {
    // điện thoại dọc 400×600 hiện màn 16:9 → ảnh 400×225 nằm giữa (y = 187.5)
    const r = fitRect(400, 600, 1920, 1080);
    expect(r).toEqual({ x: 0, y: 187.5, w: 400, h: 225 });
    expect(toNorm(200, 300, r)).toEqual({ x: 0.5, y: 0.5 });
    expect(toNorm(0, 187.5, r)).toEqual({ x: 0, y: 0 });
    expect(toNorm(450, 50, r)).toEqual({ x: 1, y: 0 }); // chạm ngoài ảnh → mép
    expect(toNorm(100, 243.75, r)).toEqual({ x: 0.25, y: 0.25 });
  });

  it('click = move + down + up cùng nút', () => {
    expect(click({ x: 0.1, y: 0.2 }, 2)).toEqual([
      { type: 'mouse', action: 'move', x: 0.1, y: 0.2 },
      { type: 'mouse', action: 'down', btn: 2, x: 0.1, y: 0.2 },
      { type: 'mouse', action: 'up', btn: 2, x: 0.1, y: 0.2 },
    ]);
  });

  it('tổ hợp phím giữ / nhả đúng thứ tự', () => {
    expect(chord('ControlLeft', 'KeyC').map((e) => (e.type === 'key' ? `${e.action}:${e.code}` : ''))).toEqual([
      'down:ControlLeft',
      'down:KeyC',
      'up:KeyC',
      'up:ControlLeft',
    ]);
  });

  it('bàn phím tiếng Việt: bộ gõ sửa ký tự vừa gõ → Backspace + chữ mới', () => {
    expect(textDiff('', 'xin')).toEqual({ backspaces: 0, insert: 'xin' });
    expect(textDiff('chao', 'chào')).toEqual({ backspaces: 2, insert: 'ào' });
    expect(textDiff('Viet', 'Việt')).toEqual({ backspaces: 2, insert: 'ệt' });
    expect(textDiff('abc', 'ab')).toEqual({ backspaces: 1, insert: '' });
    expect(textDiff('a😀', 'a')).toEqual({ backspaces: 1, insert: '' }); // emoji = 1 ký tự
    const ev = diffEvents('ca', 'cá');
    expect(ev.filter((e) => e.type === 'key' && e.action === 'down').length).toBe(1);
    expect(ev[ev.length - 1]).toEqual({ type: 'text', text: 'á' });
    expect(diffEvents('', 'x'.repeat(1200)).filter((e) => e.type === 'text').length).toBe(3); // ≤ 500 / sự kiện
  });

  it('cuộn 2 ngón: 40 px = 1 nấc, giữ phần dư', () => {
    expect(wheelSteps(95)).toEqual({ notches: 2, rest: 15 });
    expect(wheelSteps(-50)).toEqual({ notches: -1, rest: -10 });
    expect(wheelSteps(20)).toEqual({ notches: 0, rest: 20 });
  });
});

describe('remoteInput – touchpad & phóng to', () => {
  it('zoom 1 = fitRect; zoom 2 giữ điểm focus ở giữa khung và kẹp biên', () => {
    expect(viewRect(400, 600, 1920, 1080, 1, { x: 0.5, y: 0.5 })).toEqual(fitRect(400, 600, 1920, 1080));
    // ảnh 400×225 → 800×450: rộng hơn khung → focus 0.5 nằm giữa (x = -200); cao vẫn nhỏ hơn khung → căn giữa
    expect(viewRect(400, 600, 1920, 1080, 2, { x: 0.5, y: 0.5 })).toEqual({ x: -200, y: 75, w: 800, h: 450 });
    // focus sát mép trái → không để lộ khoảng trống bên trái
    expect(viewRect(400, 600, 1920, 1080, 2, { x: 0, y: 0.5 }).x).toBe(0);
    expect(viewRect(400, 600, 1920, 1080, 2, { x: 1, y: 0.5 }).x).toBe(-400);
    // điểm focus quy đổi ngược đúng về tâm khung
    const r = viewRect(400, 600, 1920, 1080, 3, { x: 0.3, y: 0.5 });
    expect(toNorm(200, 300, r)).toEqual({ x: 0.3, y: 0.5 });
  });

  it('tốc độ chuột: chậm < vừa < nhanh, vuốt nhanh đi xa hơn, có trần', () => {
    expect(pointerGain(0.1, 'slow')).toBeLessThan(pointerGain(0.1, 'normal'));
    expect(pointerGain(0.1, 'normal')).toBeLessThan(pointerGain(0.1, 'fast'));
    expect(pointerGain(0.05)).toBeLessThan(1); // chậm → chính xác hơn ngón
    expect(pointerGain(2)).toBeGreaterThan(pointerGain(0.5));
    expect(pointerGain(100)).toBe(2.5);
  });

  it('dời con trỏ theo ngón và kẹp 0–1', () => {
    expect(moveCursor({ x: 0.5, y: 0.5 }, 40, -45, 400, 225, 1)).toEqual({ x: 0.6, y: 0.3 });
    expect(moveCursor({ x: 0.95, y: 0.02 }, 400, -100, 400, 225, 1)).toEqual({ x: 1, y: 0 });
  });
});

describe('chunkUtf16 (v1.19)', () => {
  it('đếm theo đơn vị UTF-16, không cắt đôi emoji', () => {
    const emoji = '😀'.repeat(400); // 800 đơn vị
    const parts = chunkUtf16(emoji, 500);
    expect(parts.every((p) => p.length <= 500)).toBe(true);
    expect(parts.join('')).toBe(emoji);
    expect(parts[0].length).toBe(500); // 250 emoji trọn vẹn
    const odd = 'a' + '😀'.repeat(300);
    const p2 = chunkUtf16(odd, 500);
    expect(p2[0].length).toBe(499); // không để nửa emoji ở cuối
    expect(p2.join('')).toBe(odd);
  });
  it('diffEvents dùng chunkUtf16', () => {
    const ev = diffEvents('', '😀'.repeat(400));
    expect(ev.filter((e) => e.type === 'text').length).toBe(2);
  });
});

describe('v1.19: tốc độ ngón theo dấu thời gian sự kiện', () => {
  it('sự kiện dồn tới cùng lúc (Date.now chênh 0 ms) vẫn tính đúng theo timestamp', () => {
    // ngón đi 8 px trong 16 ms = 0,5 px/ms; Date.now chênh 0 → trước đây 8 px/ms → hệ số kịch trần 2,5
    expect(fingerSpeed(8, 1016, 1000, 0)).toBe(0.5);
    expect(pointerGain(fingerSpeed(8, 1016, 1000, 0))).toBeCloseTo(1.1);
  });
  it('thiếu / hỏng / lùi timestamp → dùng khoảng Date.now dự phòng', () => {
    expect(fingerSpeed(10, undefined, 1000, 20)).toBe(0.5);
    expect(fingerSpeed(10, 1000, undefined, 20)).toBe(0.5);
    expect(fingerSpeed(10, 990, 1000, 20)).toBe(0.5);
    expect(fingerSpeed(10, 1000, 1000, 0)).toBe(10);
  });
});

describe('v1.19: ô gõ phím – chọn bản so sánh', () => {
  it('onChangeText dồn 2 lần trước khi render lại không gửi lặp chữ', () => {
    // render cũ vẫn là "" nhưng ô đã báo "a" → lần 2 "ab" phải so với "a"
    expect(diffEvents(pickDiffBase('a', 'a', 'ab'), 'ab')).toEqual([{ type: 'text', text: 'b' }]);
  });
  it('sau khi cắt ngắn: ô chưa / đã nhận giá trị cắt ngắn đều chỉ gửi ký tự mới', () => {
    const full = 'x'.repeat(41) + 'abcdefghijklmnopqrst'; // 61 ký tự
    const trimmed = 'abcdefghijklmnopqrst';
    expect(diffEvents(pickDiffBase(full, trimmed, full + 'u'), full + 'u')).toEqual([{ type: 'text', text: 'u' }]);
    expect(diffEvents(pickDiffBase(full, trimmed, trimmed + 'u'), trimmed + 'u')).toEqual([{ type: 'text', text: 'u' }]);
  });
});
