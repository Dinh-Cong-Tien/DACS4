import { describe, expect, it } from 'vitest';
import {
  THUMB_STALE_MS,
  applyThumbSnapshot,
  dropThumb,
  newerThumb,
  parseThumbTime,
  resetThumbs,
  thumbKind,
  useThumbs,
} from './thumbnailStore';

const T0 = 1_700_000_000_000;
const t = (ageMs: number) => ({ src: 'data:image/jpeg;base64,AA', at: T0 - ageMs });

describe('thumbKind', () => {
  it('lưới tắt / máy offline', () => {
    expect(thumbKind(t(0), 'ONLINE', T0, T0, false).kind).toBe('off');
    expect(thumbKind(t(0), 'OFFLINE', T0, T0).kind).toBe('offline');
  });
  it('chưa có ảnh: chờ hình rồi mới báo mất tín hiệu sau 15 s', () => {
    expect(thumbKind(undefined, 'ONLINE', T0, T0 - 3000).kind).toBe('waiting');
    expect(thumbKind(undefined, 'ONLINE', T0, T0 - THUMB_STALE_MS - 1).kind).toBe('nosignal');
  });
  it('ảnh mới → trực tiếp; vài giây → x giây trước; > 15 s → stale', () => {
    expect(thumbKind(t(1000), 'ONLINE', T0, 0)).toEqual({ kind: 'live', ageSec: 1 });
    expect(thumbKind(t(7400), 'LOCKED', T0, 0)).toEqual({ kind: 'recent', ageSec: 7 });
    expect(thumbKind(t(THUMB_STALE_MS + 500), 'IN_EXAM', T0, 0)).toEqual({ kind: 'stale', ageSec: 15 });
  });
  it('đồng hồ lệch (ảnh ở tương lai) không cho tuổi âm', () => {
    expect(thumbKind(t(-5000), 'ONLINE', T0, 0)).toEqual({ kind: 'live', ageSec: 0 });
  });
});

describe('merge & thời gian', () => {
  it('newerThumb giữ ảnh mới hơn', () => {
    expect(newerThumb(t(1000), t(5000)).at).toBe(T0 - 1000);
    expect(newerThumb(t(5000), t(1000)).at).toBe(T0 - 1000);
    expect(newerThumb(undefined, t(5000)).at).toBe(T0 - 5000);
  });
  it('parseThumbTime: hỏng hoặc ở tương lai → now', () => {
    expect(parseThumbTime('garbage', T0)).toBe(T0);
    expect(parseThumbTime(null, T0)).toBe(T0);
    expect(parseThumbTime(new Date(T0 + 60_000).toISOString(), T0)).toBe(T0);
    expect(parseThumbTime(new Date(T0 - 60_000).toISOString(), T0)).toBe(T0 - 60_000);
  });
});

describe('store', () => {
  it('snapshot chỉ áp cho phòng đang xem, không ghi đè ảnh mới hơn; đổi phòng xóa hết', () => {
    resetThumbs(1);
    useThumbs.setState({ items: { 5: { src: 'live', at: Date.now() + 1000 } } });
    applyThumbSnapshot(1, [
      { computerId: 5, jpegBase64: 'old', timestamp: new Date(Date.now() - 4000).toISOString() },
      { computerId: 6, jpegBase64: 'BB', timestamp: new Date(Date.now() - 4000).toISOString() },
    ]);
    applyThumbSnapshot(2, [{ computerId: 7, jpegBase64: 'CC', timestamp: '' }]);
    const items = useThumbs.getState().items;
    expect(items[5].src).toBe('live');
    expect(items[6].src).toBe('data:image/jpeg;base64,BB');
    expect(items[7]).toBeUndefined();

    const before6 = items[6];
    dropThumb(5);
    expect(useThumbs.getState().items[5]).toBeUndefined();
    expect(useThumbs.getState().items[6]).toBe(before6); // tham chiếu giữ nguyên → thẻ khác không re-render

    resetThumbs(2);
    expect(useThumbs.getState().items).toEqual({});
    expect(useThumbs.getState().roomId).toBe(2);
  });

  it('v1.19: Server nhanh giờ hơn – ảnh STOMP nhận sau lúc gửi GET không bị snapshot cũ ghi đè; ảnh STOMP nhận trước GET thì bị thay', () => {
    resetThumbs(1);
    const requestedAt = Date.now() - 2000;
    // ảnh 9: nhận trước lúc gửi GET (cũ) → snapshot thay; ảnh 5: nhận sau lúc gửi GET → giữ
    useThumbs.setState({ items: { 5: { src: 'live', at: requestedAt + 500 }, 9: { src: 'old9', at: requestedAt - 60_000 } } });
    const ahead = new Date(Date.now() + 30_000).toISOString(); // giờ Server nhanh 30 s → kẹp về now
    applyThumbSnapshot(1, [
      { computerId: 5, jpegBase64: 'SNAP5', timestamp: ahead },
      { computerId: 9, jpegBase64: 'SNAP9', timestamp: new Date(Date.now() - 90_000).toISOString() },
    ], requestedAt);
    const items = useThumbs.getState().items;
    expect(items[5].src).toBe('live');
    expect(items[9].src).toBe('data:image/jpeg;base64,SNAP9');
  });
});
