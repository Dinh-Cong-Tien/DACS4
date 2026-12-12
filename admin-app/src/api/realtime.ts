import { Client, type IFrame, type StompSubscription } from '@stomp/stompjs';
import { create } from 'zustand';
import { classifyStompError, createBurstCounter, emitRoomForbidden, isRemoteExtrasDest, shouldAttach } from '../lib/roomAccess';
import { clientId, loadSettings, toWsUrl } from '../lib/settings';
import { useAuth } from '../store/authStore';
import type { RemoteQualityMode } from './types';

export type ConnState = 'idle' | 'connecting' | 'connected' | 'reconnecting';

export const useConnection = create<{ state: ConnState; since: number }>(() => ({ state: 'idle', since: Date.now() }));
const setConn = (state: ConnState) => {
  if (useConnection.getState().state !== state) useConnection.setState({ state, since: Date.now() });
};

/**
 * v1.12: Server có hỗ trợ chọn màn hình + clipboard trong Điều khiển không (docs/03 Mục 17.4). Server cũ từ chối
 * `/topic/remote/{id}/info` / `/app/remote/{id}/monitor|clipboard|clipboard-get` → `false` tới khi đăng nhập lại.
 */
export const useRemoteExtras = create<{ supported: boolean }>(() => ({ supported: true }));

type Handler = (body: any) => void;
interface Sub {
  dest: string;
  handler: Handler;
  live: { unsubscribe: () => void } | null;
}

/**
 * Lớp bọc STOMP: giữ danh sách subscription bền vững, tự subscribe lại khi kết nối lại,
 * và báo onConnected cho từng màn hình để gọi lại REST đồng bộ (docs/06 Mục 3).
 */
class Realtime {
  private client: Client | null = null;
  private subs = new Map<number, Sub>();
  private nextId = 1;
  private connectedListeners = new Set<() => void>();
  private connected = false;
  private everConnected = false;
  /** v1.5: phòng được phép (null = tất cả). Topic `/topic/rooms/{id}/**` của phòng khác không được subscribe. */
  private allowedRooms: ReadonlySet<number> | null = null;
  /** ≥ 3 lần SUBSCRIBE bị từ chối trong 60 s → dừng hẳn (không lặp kết nối lại → ERROR mãi). */
  private forbiddenBurst = createBurstCounter(3, 60_000);

  start(token: string) {
    this.stop();
    const s = loadSettings();
    this.everConnected = false;
    this.allowedRooms = null;
    this.forbiddenBurst.reset();
    useRemoteExtras.setState({ supported: true });
    setConn('connecting');

    // Callback của client cũ (đã stop() rồi start() lại) có thể chạy muộn → bỏ qua, không đụng trạng thái mới.
    const client: Client = new Client({
      brokerURL: toWsUrl(s.serverUrl),
      connectHeaders: { Authorization: `Bearer ${token}`, clientId },
      reconnectDelay: 3000,
      heartbeatIncoming: 10000,
      heartbeatOutgoing: 10000,
      onConnect: () => {
        if (client === this.client) this.handleConnected();
      },
      onWebSocketClose: () => {
        if (client !== this.client) return;
        this.connected = false;
        for (const sub of this.subs.values()) sub.live = null;
        setConn(this.everConnected ? 'reconnecting' : 'connecting');
      },
      // JWT hết hạn / bị từ chối CONNECT → logout, không thử lại vô hạn.
      // v1.5: ERROR sau CONNECTED = SUBSCRIBE topic của phòng không được phân công → không đăng xuất,
      // báo kênh ROOM_FORBIDDEN (tải lại quyền/phòng → các màn hình tự bỏ subscription không còn hợp lệ).
      onStompError: (frame: IFrame) => {
        if (client !== this.client) return;
        const message = frame.headers.message;
        const kind = classifyStompError(this.connected, message);
        if (kind === 'ack-unsupported') {
          // Server cũ: thôi gửi ack (luồng hình chạy như trước), để stompjs tự kết nối lại – KHÔNG đăng xuất.
          if (!this.ackUnsupported) console.warn('[stomp] Server chưa hỗ trợ ack khung hình – tắt ack', message);
          this.ackUnsupported = true;
          return;
        }
        if (kind === 'quality-unsupported') {
          if (!this.qualityUnsupported) console.warn('[stomp] Server chưa hỗ trợ chọn chất lượng Điều khiển – tắt', message);
          this.qualityUnsupported = true;
          return;
        }
        if (kind === 'remote-extras-unsupported') {
          // Server cũ: bỏ subscription /info (không đăng ký lại khi stompjs tự kết nối lại → không lặp ERROR),
          // thôi gửi /monitor, /clipboard*. KHÔNG coi là mất quyền phòng, KHÔNG đăng xuất; Điều khiển vẫn chạy.
          if (useRemoteExtras.getState().supported) console.warn('[stomp] Server chưa hỗ trợ chọn màn hình / clipboard – tắt', message);
          this.disableRemoteExtras();
          return;
        }
        if (kind === 'forbidden') {
          if (!this.forbiddenBurst.hit()) {
            console.warn('[stomp] SUBSCRIBE bị từ chối', message);
            emitRoomForbidden({ source: 'stomp', message });
            return;
          }
          console.warn('[stomp] bị từ chối nhiều lần liên tiếp – dừng kết nối realtime', message);
        } else {
          console.warn('[stomp] ERROR', message);
        }
        this.stop();
        useAuth.getState().logout('expired');
      },
    });
    this.client = client;
    client.activate();
  }

  /** FT-13: "Thử lại ngay" – bỏ chờ 3 giây của lần kết nối lại tự động. */
  retryNow() {
    const c = this.client;
    if (!c || this.connected) return;
    void c.deactivate().then(() => {
      if (c === this.client) c.activate();
    });
  }

  stop() {
    this.connected = false;
    const c = this.client;
    this.client = null;
    if (c) void c.deactivate();
    for (const sub of this.subs.values()) sub.live = null;
    setConn('idle');
  }

  get isConnected() {
    return this.connected;
  }

  subscribe(dest: string, handler: Handler): () => void {
    // v1.12: Server cũ không có topic /info → không đăng ký (tránh ERROR → đóng kết nối)
    if (!useRemoteExtras.getState().supported && isRemoteExtrasDest(dest)) return () => {};
    const id = this.nextId++;
    const sub: Sub = { dest, handler, live: null };
    this.subs.set(id, sub);
    if (this.connected) this.attach(sub);
    return () => {
      sub.live?.unsubscribe();
      this.subs.delete(id);
    };
  }

  /**
   * v1.5: cập nhật danh sách phòng được phép (null = tất cả). Bỏ subscription đang sống của phòng bị thu hồi,
   * gắn lại subscription đang chờ của phòng vừa được cấp.
   */
  setAllowedRooms(allowed: ReadonlySet<number> | null) {
    this.allowedRooms = allowed;
    for (const sub of this.subs.values()) {
      const ok = shouldAttach(sub.dest, allowed);
      if (!ok && sub.live) {
        sub.live.unsubscribe();
        sub.live = null;
      } else if (ok && !sub.live && this.connected) {
        this.attach(sub);
      }
    }
  }

  publish(dest: string, body: unknown) {
    if (!this.connected) return;
    this.client?.publish({ destination: dest, body: JSON.stringify(body) });
  }

  /** v1.8.7: Server chưa có /ack (bản cũ) → true, không gửi nữa (nhớ tới khi tải lại app). */
  private ackUnsupported = false;

  /** v1.8.7: báo Server đã nhận 1 khung hình của máy (luồng Điều khiển độ trễ thấp). Server cũ → bỏ qua. */
  ackFrame(computerId: number, seq?: number) {
    if (this.ackUnsupported) return;
    // v1.19: kèm seq → Server khớp ĐÚNG khung (ack trễ / 2 người xem cùng máy không làm sai RTT, cửa sổ)
    this.publish(`/app/remote/${computerId}/ack`, typeof seq === 'number' && seq >= 0 ? { seq } : {});
  }

  /** v1.12: Server cũ từ chối chọn màn hình / clipboard → bỏ mọi subscription /info, ghi nhớ tới khi đăng nhập lại. */
  private disableRemoteExtras() {
    for (const [id, sub] of this.subs) {
      if (!isRemoteExtrasDest(sub.dest)) continue;
      try {
        sub.live?.unsubscribe();
      } catch {
        /* kết nối đã đóng */
      }
      sub.live = null;
      this.subs.delete(id);
    }
    useRemoteExtras.setState({ supported: false });
  }

  private sendExtra(dest: string, body: unknown): boolean {
    if (!this.connected || !useRemoteExtras.getState().supported) return false;
    this.publish(dest, body);
    return true;
  }

  // ---- v1.12 (docs/03 Mục 17.4): chọn màn hình & clipboard trong phiên Điều khiển.
  // Trả false khi chưa kết nối hoặc Server chưa hỗ trợ. ----
  /** Chuyển màn hình đang stream (Server gửi REMOTE_MONITOR). */
  remoteMonitor(computerId: number, index: number): boolean {
    return this.sendExtra(`/app/remote/${computerId}/monitor`, { index });
  }

  /** Đặt clipboard của máy trạm (Server gửi CLIPBOARD_SET; máy đang thi → Server bỏ qua). */
  remoteClipboardSet(computerId: number, text: string): boolean {
    return this.sendExtra(`/app/remote/${computerId}/clipboard`, { text });
  }

  /** v1.18: Server cũ từ chối /quality → không gửi nữa (nhớ tới khi tải lại app). */
  private qualityUnsupported = false;

  /**
   * v1.18 (docs/03 Mục 17.4): chọn chế độ chất lượng Điều khiển (Tự động / Nét nhất / Cân bằng / Tiết kiệm). Chỉ gọi sau khi
   * đã nhận sự kiện QUALITY (= Server hỗ trợ). Trả false khi chưa kết nối / Server không hỗ trợ.
   */
  remoteQuality(computerId: number, mode: RemoteQualityMode): boolean {
    if (this.qualityUnsupported) return false;
    return this.sendExtra(`/app/remote/${computerId}/quality`, { mode });
  }

  /** Đọc clipboard máy trạm – kết quả về `/topic/remote/{id}/info` `{type: "CLIPBOARD"}`. */
  remoteClipboardGet(computerId: number): boolean {
    return this.sendExtra(`/app/remote/${computerId}/clipboard-get`, {});
  }

  /** Gọi mỗi lần (kết nối lại) thành công. Nếu đang kết nối, gọi ngay 1 lần. */
  onConnected(cb: () => void): () => void {
    this.connectedListeners.add(cb);
    if (this.connected) cb();
    return () => this.connectedListeners.delete(cb);
  }

  private handleConnected() {
    this.connected = true;
    this.everConnected = true;
    setConn('connected');
    for (const sub of this.subs.values()) this.attach(sub);
    for (const cb of [...this.connectedListeners]) {
      try {
        cb();
      } catch (e) {
        console.error(e);
      }
    }
  }

  private attach(sub: Sub) {
    if (!this.client || !shouldAttach(sub.dest, this.allowedRooms)) return;
    const s: StompSubscription = this.client.subscribe(sub.dest, (msg) => {
      try {
        sub.handler(JSON.parse(msg.body));
      } catch (e) {
        console.warn('[stomp] bad message', sub.dest, e);
      }
    });
    sub.live = s;
  }
}

export const realtime = new Realtime();
