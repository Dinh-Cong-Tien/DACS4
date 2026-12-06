import { describe, expect, it, vi } from 'vitest';
import {
  classifyStompError,
  isRemoteExtrasDest,
  createBurstCounter,
  emitRoomForbidden,
  isRoomForbidden,
  noRoomState,
  onRoomForbidden,
  parseScope,
  pickRoom,
  shouldAttach,
} from './roomAccess';

describe('isRoomForbidden (v1.5)', () => {
  it('chỉ 403 với mã ROOM_FORBIDDEN (trường error hoặc code)', () => {
    expect(isRoomForbidden(403, { status: 403, error: 'ROOM_FORBIDDEN', message: 'x' })).toBe(true);
    expect(isRoomForbidden(403, { code: 'ROOM_FORBIDDEN' })).toBe(true);
    expect(isRoomForbidden(403, { error: 'FORBIDDEN' })).toBe(false);
    expect(isRoomForbidden(404, { error: 'ROOM_FORBIDDEN' })).toBe(false);
    expect(isRoomForbidden(403, undefined)).toBe(false);
    expect(isRoomForbidden(403, 'ROOM_FORBIDDEN')).toBe(false);
  });
});

describe('parseScope', () => {
  it('lấy phòng / máy / ca thi từ URL', () => {
    expect(parseScope('/api/v1/rooms/3/thumbnails/start')).toEqual({ roomId: 3 });
    expect(parseScope('/api/v1/computers/12/remote/start')).toEqual({ computerId: 12 });
    expect(parseScope('/api/v1/exams/7/results?x=1')).toEqual({ examId: 7 });
    expect(parseScope('/api/v1/computers/commands')).toEqual({});
    expect(parseScope(undefined)).toEqual({});
  });
});

describe('pickRoom – fallback lastRoomId', () => {
  const rooms = [{ id: 4 }, { id: 9 }];
  it('giữ phòng đang xem nếu còn được phép', () => expect(pickRoom(rooms, 9, 4)).toBe(9));
  it('phòng đang xem bị thu hồi → lastRoomId nếu còn được phép', () => expect(pickRoom(rooms, 1, 4)).toBe(4));
  it('lastRoomId không còn được phép → phòng đầu tiên được phép', () => expect(pickRoom(rooms, null, 2)).toBe(4));
  it('không có phòng nào → null', () => expect(pickRoom([], 4, 4)).toBeNull());
});

describe('shouldAttach – bộ lọc topic STOMP', () => {
  const allowed = new Set([1]);
  it('topic phòng: chỉ phòng được phép', () => {
    expect(shouldAttach('/topic/rooms/1/thumbnails', allowed)).toBe(true);
    expect(shouldAttach('/topic/rooms/2/thumbnails', allowed)).toBe(false);
    expect(shouldAttach('/topic/rooms/12/thumbnails', allowed)).toBe(false);
  });
  it('topic toàn cục / remote / exam không bị chặn phía client; ADMIN (null) → tất cả', () => {
    expect(shouldAttach('/topic/computers/status', allowed)).toBe(true);
    expect(shouldAttach('/topic/remote/5', allowed)).toBe(true);
    expect(shouldAttach('/topic/rooms/2/thumbnails', null)).toBe(true);
  });
});

describe('classifyStompError', () => {
  it('trước CONNECTED → lỗi xác thực (đăng xuất như cũ)', () => expect(classifyStompError(false, 'FORBIDDEN')).toBe('auth'));
  it('sau CONNECTED → SUBSCRIBE bị từ chối, không đăng xuất', () => {
    expect(classifyStompError(true, 'FORBIDDEN')).toBe('forbidden');
    expect(classifyStompError(true, undefined)).toBe('forbidden');
  });
  it('sau CONNECTED nhưng nói về token → xác thực', () => expect(classifyStompError(true, 'JWT expired')).toBe('auth'));
  it('v1.8.7: Server cũ từ chối SEND /ack → không phải lỗi đăng nhập, chỉ tắt ack', () => {
    expect(classifyStompError(true, 'FORBIDDEN: không được gửi tới /app/remote/88/ack')).toBe('ack-unsupported');
    expect(classifyStompError(false, 'FORBIDDEN: không được gửi tới /app/remote/88/ack')).toBe('ack-unsupported');
    expect(classifyStompError(true, 'FORBIDDEN: không được gửi tới /app/remote/88/input')).toBe('forbidden');
  });
  it('v1.18: Server cũ từ chối SEND /quality → chỉ tắt ô chọn chất lượng', () => {
    expect(classifyStompError(true, 'FORBIDDEN: không được gửi tới /app/remote/88/quality')).toBe('quality-unsupported');
    expect(classifyStompError(true, 'FORBIDDEN: không được gửi tới /app/remote/88/quality-x')).toBe('forbidden');
  });
});

describe('createBurstCounter – chống vòng lặp ERROR → kết nối lại', () => {
  it('chạm ngưỡng 3 lần trong 60 s; lần cũ hết hạn thì không tính', () => {
    const c = createBurstCounter(3, 60_000);
    expect(c.hit(0)).toBe(false);
    expect(c.hit(1000)).toBe(false);
    expect(c.hit(70_000)).toBe(false); // 2 lần đầu đã quá 60 s
    expect(c.hit(71_000)).toBe(false);
    expect(c.hit(72_000)).toBe(true);
  });
});

describe('noRoomState – giáo viên chưa được phân công', () => {
  it('giáo viên, đã tải, 0 phòng → trạng thái trống ở mọi trang theo phòng', () => {
    for (const p of ['/overview', '/monitor', '/alerts', '/exams', '/exams/3', '/computers/5'])
      expect(noRoomState(p, false, true, 0)).toBe('unassigned');
  });
  it('trang không theo phòng (Cài đặt, Lịch sử lệnh) vẫn dùng được', () => {
    expect(noRoomState('/settings', false, true, 0)).toBeNull();
    expect(noRoomState('/history', false, true, 0)).toBeNull();
  });
  it('chưa tải xong hoặc có phòng → không chặn', () => {
    expect(noRoomState('/monitor', false, false, 0)).toBeNull();
    expect(noRoomState('/monitor', false, true, 2)).toBeNull();
  });
  it('ADMIN chưa tạo phòng → gợi ý trang Quản trị', () => {
    expect(noRoomState('/monitor', true, true, 0)).toBe('no-rooms');
    expect(noRoomState('/alerts', true, true, 0)).toBeNull();
  });
});

describe('kênh sự kiện ROOM_FORBIDDEN', () => {
  it('phát tới mọi listener, listener lỗi không chặn listener khác', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const a = vi.fn(() => {
      throw new Error('x');
    });
    const b = vi.fn();
    const offA = onRoomForbidden(a);
    const offB = onRoomForbidden(b);
    emitRoomForbidden({ source: 'rest', roomId: 2 });
    expect(b).toHaveBeenCalledWith({ source: 'rest', roomId: 2 });
    offA();
    offB();
    emitRoomForbidden({ source: 'stomp' });
    expect(b).toHaveBeenCalledTimes(1);
    warn.mockRestore();
  });
});

describe('classifyStompError – v1.12 chọn màn hình & clipboard trên Server cũ', () => {
  it('SUBSCRIBE /info hoặc SEND /monitor | /clipboard | /clipboard-get bị từ chối → remote-extras-unsupported', () => {
    expect(classifyStompError(true, 'FORBIDDEN: không được đăng ký /topic/remote/88/info')).toBe('remote-extras-unsupported');
    expect(classifyStompError(true, 'FORBIDDEN: không được gửi tới /app/remote/88/monitor')).toBe('remote-extras-unsupported');
    expect(classifyStompError(true, 'FORBIDDEN: không được gửi tới /app/remote/88/clipboard')).toBe('remote-extras-unsupported');
    expect(classifyStompError(true, 'FORBIDDEN: không được gửi tới /app/remote/88/clipboard-get')).toBe('remote-extras-unsupported');
    expect(classifyStompError(false, 'FORBIDDEN: không được đăng ký /topic/remote/88/info')).toBe('remote-extras-unsupported');
  });
  it('khung hình / input / topic khác vẫn là forbidden; ack giữ nguyên', () => {
    expect(classifyStompError(true, 'FORBIDDEN: không được đăng ký /topic/remote/88')).toBe('forbidden');
    expect(classifyStompError(true, 'FORBIDDEN: không được đăng ký /topic/remote/88/infox')).toBe('forbidden');
    expect(classifyStompError(true, 'FORBIDDEN: không được gửi tới /app/remote/88/clipboardx')).toBe('forbidden');
    expect(classifyStompError(true, 'FORBIDDEN: không được đăng ký /topic/rooms/3/thumbnails')).toBe('forbidden');
    expect(classifyStompError(true, 'FORBIDDEN: không được gửi tới /app/remote/88/ack')).toBe('ack-unsupported');
  });
  it('isRemoteExtrasDest', () => {
    expect(isRemoteExtrasDest('/topic/remote/5/info')).toBe(true);
    expect(isRemoteExtrasDest('/app/remote/5/clipboard-get')).toBe(true);
    expect(isRemoteExtrasDest('/topic/remote/5')).toBe(false);
    expect(isRemoteExtrasDest('/app/remote/5/input')).toBe(false);
  });
});
