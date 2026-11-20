import dgram from 'node:dgram';
import { splitFrame } from './chunker';

/** Phát frame JPEG qua UDP Multicast (docs/06 Mục 1, bước 4). Chạy ở main process. */
export class MulticastBroadcaster {
  private socket: dgram.Socket | null = null;
  private ready = false;
  private frameId = 0;
  private group = '239.255.42.99';
  private port = 5005;
  private nic = '';

  // Thống kê để log fps / băng thông ở main process (AC: thu nhỏ app vẫn ~10 fps).
  private framesThisSecond = 0;
  private bytesThisSecond = 0;
  private statsTimer: NodeJS.Timeout | null = null;

  get isRunning() {
    return this.socket !== null;
  }

  async start(nicAddress: string, group: string, port: number): Promise<void> {
    if (this.socket && this.ready && this.nic === nicAddress && this.group === group && this.port === port) return;
    await this.stop();
    this.nic = nicAddress;
    this.group = group;
    this.port = port;
    this.frameId = 0;

    const socket = dgram.createSocket({ type: 'udp4', reuseAddr: true });
    this.socket = socket;
    socket.on('error', (err) => console.error('[broadcast] socket error', err));

    try {
      await this.bindSocket(socket, nicAddress);
    } catch (e) {
      // NIC đã đổi IP / không tồn tại → đóng socket hỏng, lần bấm sau phải thử lại từ đầu.
      this.socket = null;
      this.ready = false;
      try {
        socket.close();
      } catch {
        /* đã đóng */
      }
      throw e;
    }

    this.statsTimer = setInterval(() => {
      if (this.framesThisSecond > 0) {
        const mbps = (this.bytesThisSecond * 8) / 1_000_000;
        console.log(`[broadcast] ${this.framesThisSecond} fps, ${mbps.toFixed(2)} Mbps → ${this.group}:${this.port}`);
      }
      this.framesThisSecond = 0;
      this.bytesThisSecond = 0;
    }, 1000);
  }

  private bindSocket(socket: dgram.Socket, nicAddress: string): Promise<void> {
    return new Promise<void>((resolve, reject) => {
      socket.once('error', reject);
      // PHẢI bind xong mới set option multicast, nếu không ném EBADF.
      socket.bind(0, nicAddress || undefined, () => {
        try {
          if (nicAddress) socket.setMulticastInterface(nicAddress);
          socket.setMulticastTTL(2);
          socket.setMulticastLoopback(false);
          socket.off('error', reject);
          this.ready = true;
          resolve();
        } catch (e) {
          reject(e);
        }
      });
    });
  }

  sendFrame(jpeg: Uint8Array) {
    if (!this.socket || !this.ready || jpeg.byteLength === 0) return;
    this.frameId = (this.frameId + 1) >>> 0;
    const chunks = splitFrame(this.frameId, jpeg);
    for (const c of chunks) {
      this.socket.send(c, this.port, this.group);
      this.bytesThisSecond += c.length;
    }
    this.framesThisSecond++;
  }

  async stop(): Promise<void> {
    if (this.statsTimer) clearInterval(this.statsTimer);
    this.statsTimer = null;
    const s = this.socket;
    this.socket = null;
    this.ready = false;
    if (s) await new Promise<void>((r) => s.close(() => r()));
  }
}
