import { Client, type IFrame, type StompSubscription } from '@stomp/stompjs';
import { create } from 'zustand';
import { classifyStompError, createBurstCounter, emitRoomForbidden, shouldAttach } from '../lib/roomAccess';
import { clientId, loadSettings, toWsUrl } from '../lib/settings';
import { useAuth } from '../store/authStore';

export type ConnState = 'idle' | 'connecting' | 'connected' | 'reconnecting';

export const useConnection = create<{ state: ConnState; since: number }>(() => ({ state: 'idle', since: Date.now() }));
const setConn = (state: ConnState) => {
  if (useConnection.getState().state !== state) useConnection.setState({ state, since: Date.now() });
};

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
        if (classifyStompError(this.connected, message) === 'forbidden') {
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
