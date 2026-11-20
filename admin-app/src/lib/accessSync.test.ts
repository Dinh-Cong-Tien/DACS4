import { AxiosError, type AxiosResponse, type InternalAxiosRequestConfig } from 'axios';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { MeResponse, Room } from '../api/types';

// localStorage tối giản cho môi trường node.
const mem = new Map<string, string>();
(globalThis as any).localStorage = {
  getItem: (k: string) => mem.get(k) ?? null,
  setItem: (k: string, v: string) => void mem.set(k, v),
  removeItem: (k: string) => void mem.delete(k),
  clear: () => mem.clear(),
};

const toast = vi.fn();
vi.mock('../components/ui', () => ({ toast: (...a: unknown[]) => toast(...a) }));

const api = { me: vi.fn(), rooms: vi.fn() };
vi.mock('../api/endpoints', () => ({ api }));

const setAllowedRooms = vi.fn();
vi.mock('../api/realtime', () => ({ realtime: { setAllowedRooms: (a: unknown) => setAllowedRooms(a) } }));

const broadcast = { phase: 'idle' as string, roomId: null as number | null };
const stopBroadcast = vi.fn(async (_callRest: boolean) => {});
vi.mock('../store/broadcastStore', () => ({
  useBroadcast: { getState: () => broadcast },
  stopBroadcast: (callRest: boolean) => stopBroadcast(callRest),
}));

const { applyAccess, handleRoomForbidden, refreshAccess, __resetAccessSync } = await import('./accessSync');
const { useAuth } = await import('../store/authStore');
const { useComputers } = await import('../store/computerStore');
const { loadSettings, saveSettings } = await import('./settings');
const { onAccessChanged, emitRoomForbidden, onRoomForbidden } = await import('./roomAccess');
const { http } = await import('../api/http');

const room = (id: number, roomName = `LAB${id}`): Room => ({ id, roomName, ipSubnet: '', computerCount: 0, onlineCount: 0 });
const teacher: MeResponse = { id: 2, username: 'teacher', fullName: 'GV', role: 'ROLE_TEACHER' };

beforeEach(() => {
  mem.clear();
  vi.clearAllMocks();
  __resetAccessSync();
  broadcast.phase = 'idle';
  broadcast.roomId = null;
  useAuth.setState({ token: 't', user: { ...teacher }, access: null });
  useComputers.setState({ rooms: [], roomsLoaded: false, roomId: null, computers: {}, order: [], loaded: false, loadError: null });
});

describe('applyAccess – /auth/me + /rooms', () => {
  it('lastRoomId không còn được phép → chuyển sang phòng đầu tiên được phép và ghi nhớ', () => {
    saveSettings({ lastRoomId: 5 });
    const snap = applyAccess({ ...teacher, roomIds: [3, 4], allRooms: false }, [room(3), room(4)]);
    expect(useComputers.getState().roomId).toBe(3);
    expect(loadSettings().lastRoomId).toBe(3);
    expect(useAuth.getState().access).toEqual({ roomIds: [3, 4], allRooms: false });
    expect([...(snap.allowed ?? [])]).toEqual([3, 4]);
    expect(setAllowedRooms).toHaveBeenCalledWith(new Set([3, 4]));
  });

  it('lastRoomId còn được phép → giữ', () => {
    saveSettings({ lastRoomId: 4 });
    applyAccess({ ...teacher, roomIds: [3, 4] }, [room(3), room(4)]);
    expect(useComputers.getState().roomId).toBe(4);
  });

  it('phòng đang xem bị thu hồi → chuyển phòng, báo toast; dừng phát bài giảng cho phòng đó (không gọi REST)', () => {
    useComputers.setState({ roomId: 9 });
    broadcast.phase = 'live';
    broadcast.roomId = 9;
    const closed: unknown[] = [];
    const off = onAccessChanged((a) => closed.push(a));
    applyAccess({ ...teacher, roomIds: [3] }, [room(3, 'LAB03')], { announceSwitch: true });
    off();
    expect(useComputers.getState().roomId).toBe(3);
    expect(toast).toHaveBeenCalledWith('info', 'Đã chuyển phòng máy', expect.stringContaining('LAB03'));
    expect(stopBroadcast).toHaveBeenCalledWith(false);
    expect(closed).toEqual([new Set([3])]);
  });

  it('giáo viên không có phòng nào → bỏ chọn phòng, danh sách rỗng đã tải (trạng thái trống)', () => {
    useComputers.setState({ roomId: 9 });
    applyAccess({ ...teacher, roomIds: [] }, []);
    const st = useComputers.getState();
    expect(st.roomId).toBeNull();
    expect(st.roomsLoaded).toBe(true);
    expect(st.rooms).toEqual([]);
  });

  it('ADMIN (allRooms) → không lọc topic', () => {
    applyAccess({ ...teacher, role: 'ROLE_ADMIN', roomIds: [1, 2], allRooms: true }, [room(1), room(2)]);
    expect(setAllowedRooms).toHaveBeenCalledWith(null);
    expect(useAuth.getState().user?.role).toBe('ROLE_ADMIN'); // vai trò đổi giữa phiên được cập nhật
  });
});

describe('refreshAccess / handleRoomForbidden', () => {
  it('nhiều 403 cùng lúc → 1 toast, request được gộp (1 lần chạy + 1 lần chạy lại)', async () => {
    let release!: () => void;
    api.me.mockImplementation(() => new Promise((r) => (release = () => r({ ...teacher, roomIds: [3] }))));
    api.rooms.mockResolvedValue([room(3)]);
    for (let i = 0; i < 5; i++) handleRoomForbidden({ source: 'rest', roomId: 9 }, 1000 + i);
    expect(toast).toHaveBeenCalledTimes(1);
    expect(toast.mock.calls[0][0]).toBe('error');
    expect(api.me).toHaveBeenCalledTimes(1);
    release();
    await vi.waitFor(() => expect(api.me).toHaveBeenCalledTimes(2));
    release();
    await refreshAccess();
    expect(useComputers.getState().roomId).toBe(3);
  });

  it('toast lại sau 5 s', () => {
    api.me.mockResolvedValue(teacher);
    api.rooms.mockResolvedValue([]);
    handleRoomForbidden({ source: 'stomp' }, 0);
    handleRoomForbidden({ source: 'stomp' }, 4000);
    handleRoomForbidden({ source: 'stomp' }, 5000);
    expect(toast).toHaveBeenCalledTimes(2);
  });

  it('/auth/me lỗi (Server cũ) vẫn áp danh sách phòng; /rooms lỗi → toast trừ khi silent', async () => {
    api.me.mockRejectedValue(new Error('x'));
    api.rooms.mockResolvedValue([room(2)]);
    await refreshAccess();
    expect(useComputers.getState().roomId).toBe(2);
    api.rooms.mockRejectedValue(new Error('down'));
    await refreshAccess({ silent: true });
    expect(toast).not.toHaveBeenCalled();
    await refreshAccess();
    expect(toast).toHaveBeenCalledWith('error', 'Không tải được danh sách phòng', expect.any(String));
  });

  it('đã đăng xuất → bỏ qua', () => {
    useAuth.setState({ token: null });
    handleRoomForbidden({ source: 'rest' }, 0);
    expect(toast).not.toHaveBeenCalled();
    expect(api.rooms).not.toHaveBeenCalled();
  });
});

describe('http interceptor – 403 ROOM_FORBIDDEN tập trung', () => {
  const reply403 = (body: unknown) => async (config: InternalAxiosRequestConfig) => {
    const response = { data: body, status: 403, statusText: 'Forbidden', headers: {}, config } as AxiosResponse;
    throw new AxiosError('403', 'ERR_BAD_REQUEST', config, null, response);
  };

  it('phát sự kiện kèm phòng / máy lấy từ URL', async () => {
    const got: unknown[] = [];
    const off = onRoomForbidden((c) => got.push(c));
    const body = { status: 403, error: 'ROOM_FORBIDDEN', message: 'Bạn không được phân công phòng máy này' };
    await expect(http.post('/api/v1/computers/12/remote/start', null, { adapter: reply403(body) })).rejects.toBeTruthy();
    off();
    expect(got).toEqual([
      { source: 'rest', url: '/api/v1/computers/12/remote/start', message: 'Bạn không được phân công phòng máy này', computerId: 12 },
    ]);
  });

  it('request dọn dẹp (silentForbidden) và 403 khác không phát sự kiện', async () => {
    const got: unknown[] = [];
    const off = onRoomForbidden((c) => got.push(c));
    await expect(
      http.post('/api/v1/rooms/3/thumbnails/stop', null, { adapter: reply403({ error: 'ROOM_FORBIDDEN' }), silentForbidden: true }),
    ).rejects.toBeTruthy();
    await expect(http.get('/api/v1/users', { adapter: reply403({ error: 'FORBIDDEN' }) })).rejects.toBeTruthy();
    off();
    expect(got).toEqual([]);
    // sự kiện thủ công vẫn tới listener
    const off2 = onRoomForbidden((c) => got.push(c));
    emitRoomForbidden({ source: 'stomp' });
    off2();
    expect(got).toHaveLength(1);
  });
});
