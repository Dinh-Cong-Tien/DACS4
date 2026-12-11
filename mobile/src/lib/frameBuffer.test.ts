import { describe, expect, it } from 'vitest';
import { initFrameBuf, onDecoded, onNewFrame } from './frameBuffer';

describe('FrameImage double buffer (v1.19)', () => {
  it('A → B → A: khung A đã có ở lớp sau → đổi lớp ngay, không kẹt "đang giải mã"', () => {
    let b = initFrameBuf('A');
    b = onDecoded(b, 0, true); // A hiện ở lớp 0
    b = onNewFrame(b, 'B'); // B nạp vào lớp 1
    expect(b.loading).toBe(1);
    b = onDecoded(b, 1, true);
    expect(b.front).toBe(1);
    b = onNewFrame(b, 'A'); // lớp sau (0) đang giữ đúng A
    expect(b.loading).toBeNull(); // trước đây: loading = 0 mãi (Image không tải lại nguồn y hệt)
    expect(b.front).toBe(0);
    expect(b.instant).toBe(1);
    b = onNewFrame(b, 'C'); // khung sau vẫn chạy bình thường
    expect(b.loading).toBe(1);
    expect(b.keys[1]).toBe('C');
  });

  it('khung chờ (next) trùng ảnh lớp sau → cũng đổi ngay', () => {
    let b = initFrameBuf('A');
    b = onDecoded(b, 0, true);
    b = onNewFrame(b, 'B');
    b = onNewFrame(b, 'A'); // tới khi B còn đang giải mã → next = A
    expect(b.next).toBe('A');
    b = onDecoded(b, 1, true); // B xong → front 1; next A nằm sẵn ở lớp 0
    expect(b.front).toBe(0);
    expect(b.loading).toBeNull();
    expect(b.instant).toBe(1);
  });

  it('nhiều khung tới khi đang giải mã → chỉ giữ khung mới nhất', () => {
    let b = initFrameBuf('A');
    b = onNewFrame(b, 'B');
    b = onNewFrame(b, 'C');
    expect(b.next).toBe('C');
    b = onDecoded(b, 0, true);
    expect(b.loading).toBe(1);
    expect(b.keys[1]).toBe('C');
  });

  it('lỗi giải mã: giữ lớp trước, không kẹt', () => {
    let b = initFrameBuf('A');
    b = onDecoded(b, 0, true);
    b = onNewFrame(b, 'X');
    b = onDecoded(b, 1, false);
    expect(b.front).toBe(0);
    expect(b.loading).toBeNull();
    expect(onDecoded(b, 1, true)).toBe(b); // sự kiện lạc bị bỏ
  });
});
