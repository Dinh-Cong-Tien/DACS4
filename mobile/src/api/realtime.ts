// STOMP qua WebSocket thuần tới /ws-lab (docs/03 Mục 6). Giữ danh sách subscription bền vững, tự đăng ký lại khi kết nối lại.
import { Client, type IFrame, type StompSubscription } from '@stomp/stompjs';
import { create } from 'zustand';
import { toWsUrl } from '../lib/serverUrl';
import { installTextCodecs } from '../lib/textCodec';
import { clientId } from './http';

installTextCodecs();

export type ConnState = 'idle' | 'connecting' | 'connected' | 'reconnecting';
export const useConnection = create<{ state: ConnState }>(() => ({ state: 'idle' }));
const setConn = (state: ConnState) => {
  if (useConnection.getState().state !== state) useConnection.setState({ state });
};

type Handler = (body: any) => void;
interface Sub {
  dest: string;
  handler: Handler;
  live: StompSubscription | null;
}

class Realtime {
  private client: Client | null = null;
  private subs = new Map<number, Sub>();
  private nextId = 1;
  private listeners = new Set<() => void>();
  private connected = false;
  private everConnected = false;
  private onFatal: ((reason: string) => void) | null = null;

  start(serverUrl: string, token: string, onFatal: (reason: string) => void) {
    this.stop();
    this.onFatal = onFatal;
    this.everConnected = false;
    setConn('connecting');
    const client: Client = new Client({
      brokerURL: toWsUrl(serverUrl),
      connectHeaders: { Authorization: `Bearer ${token}`, clientId },
      reconnectDelay: 3000,
      heartbeatIncoming: 10000,
      heartbeatOutgoing: 10000,
      // React Native: WebSocket cắt chuỗi tại ký tự NULL → gửi frame nhị phân + tự bù NULL cuối frame (khuyến nghị của stompjs)
      forceBinaryWSFrames: true,
      appendMissingNULLonIncoming: true,
      onConnect: () => {
        if (client === this.client) this.handleConnected();
      },
      onWebSocketClose: () => {
        if (client !== this.client) return;
        this.connected = false;
        for (const s of this.subs.values()) s.live = null;
        setConn(this.everConnected ? 'reconnecting' : 'connecting');
      },
      onStompError: (frame: IFrame) => {
        if (client !== this.client) return;
        const message = frame.headers.message ?? '';
        // ERROR sau khi đã kết nối mà bắt đầu bằng FORBIDDEN = đăng ký topic của phòng không được phân công → không đăng xuất.
        if (this.connected && /^FORBIDDEN/i.test(message)) {
          console.warn('[stomp] bị từ chối', message);
          return;
        }
        console.warn('[stomp] ERROR', message);
        this.stop();
        this.onFatal?.('expired');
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
    for (const s of this.subs.values()) s.live = null;
    setConn('idle');
  }

  get isConnected() {
    return this.connected;
  }

  /** Đăng ký 1 destination; trả hàm hủy. Gọi khi chưa kết nối vẫn được – sẽ tự gắn khi kết nối. */
  subscribe(dest: string, handler: Handler): () => void {
    const id = this.nextId++;
    const sub: Sub = { dest, handler, live: null };
    this.subs.set(id, sub);
    if (this.connected) this.attach(sub);
    return () => {
      try {
        sub.live?.unsubscribe();
      } catch {
        /* kết nối đã đóng */
      }
      this.subs.delete(id);
    };
  }

  publish(dest: string, body: unknown) {
    if (!this.connected || !this.client) return;
    this.client.publish({ destination: dest, body: JSON.stringify(body) });
  }

  /** Gọi mỗi lần (kết nối lại) thành công – màn hình dùng để tải lại REST cho khớp. Đang kết nối → gọi ngay. */
  onConnected(cb: () => void): () => void {
    this.listeners.add(cb);
    if (this.connected) cb();
    return () => {
      this.listeners.delete(cb);
    };
  }

  /** Như onConnected nhưng KHÔNG gọi ngay – chỉ gọi ở các lần kết nối (lại) sau. */
  onReconnected(cb: () => void): () => void {
    this.listeners.add(cb);
    return () => {
      this.listeners.delete(cb);
    };
  }

  private handleConnected() {
    this.connected = true;
    this.everConnected = true;
    setConn('connected');
    for (const s of this.subs.values()) this.attach(s);
    for (const cb of [...this.listeners]) {
      try {
        cb();
      } catch (e) {
        console.error(e);
      }
    }
  }

  private attach(sub: Sub) {
    if (!this.client) return;
    sub.live = this.client.subscribe(sub.dest, (msg) => {
      try {
        sub.handler(JSON.parse(msg.body));
      } catch (e) {
        console.warn('[stomp] gói tin lỗi', sub.dest, e);
      }
    });
  }
}

export const realtime = new Realtime();
