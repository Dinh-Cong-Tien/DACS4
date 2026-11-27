import dgram from 'node:dgram';
import os from 'node:os';
import { splitFrame } from './chunker';

/** v1.8.1 (docs/01 Mục 7.2): cổng UDP cố định của socket gửi thẳng – Agent gửi gói chào RX_HELLO về cổng này. */
export const UNICAST_PORT = 5006;

const ipToInt = (ip: string): number | null => {
  const p = ip.split('.').map(Number);
  if (p.length !== 4 || p.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) return null;
  return ((p[0] << 24) | (p[1] << 16) | (p[2] << 8) | p[3]) >>> 0;
};

/** `ip` nằm trong mạng của card (`nicIp` + `netmask`)? Dữ liệu sai → false. */
export function inSubnet(ip: string, nicIp: string, netmask: string): boolean {
  const a = ipToInt(ip);
  const b = ipToInt(nicIp);
  const m = ipToInt(netmask);
  if (a == null || b == null || m == null) return false;
  return ((a & m) >>> 0) === ((b & m) >>> 0);
}

type Nic = { address: string; netmask: string };

/** Mọi IPv4 thật của máy này (bỏ loopback, 169.254.x tự cấp). */
export function localNics(): Nic[] {
  const out: Nic[] = [];
  for (const addrs of Object.values(os.networkInterfaces())) {
    for (const a of addrs ?? []) {
      if (a.family === 'IPv4' && !a.internal && !a.address.startsWith('169.254.')) out.push({ address: a.address, netmask: a.netmask });
    }
  }
  return out;
}

/**
 * Máy nào cần GỬI THẲNG (unicast): máy không cùng mạng LAN với card phát → multicast không tới (Tailscale / WireGuard /
 * khác subnet). Máy cùng mạng với card phát đã nhận multicast → không gửi thêm (tránh nhân đôi băng thông cả phòng).
 * Chưa chọn card (`nic` rỗng) → coi mọi card của máy là "cùng mạng".
 */
export function pickUnicastTargets(targets: string[], nic: string, nics: Nic[]): string[] {
  const lan = nic ? nics.filter((n) => n.address === nic) : nics;
  const out: string[] = [];
  for (const ip of targets ?? []) {
    if (!ip || ipToInt(ip) == null || ip.startsWith('127.') || ip === nic || out.includes(ip)) continue;
    if (lan.some((n) => inSubnet(ip, n.address, n.netmask))) continue;
    out.push(ip);
  }
  return out;
}

/** Phát frame JPEG qua UDP Multicast (docs/06 Mục 1, bước 4) + gửi thẳng tới máy khác mạng (docs/01 Mục 7.2). Chạy ở main process. */
export class MulticastBroadcaster {
  private socket: dgram.Socket | null = null;
  private ready = false;
  private frameId = 0;
  private group = '239.255.42.99';
  private port = 5005;
  private nic = '';
  private unicastTargets: string[] = [];
  /** Socket gửi thẳng: bind 0.0.0.0 (không gắn card) để hệ điều hành tự chọn đường – Tailscale, Wi-Fi… */
  private uni: dgram.Socket | null = null;
  private uniPort = 0;

  // Thống kê để log fps / băng thông ở main process (AC: thu nhỏ app vẫn ~10 fps).
  private framesThisSecond = 0;
  private bytesThisSecond = 0;
  private statsTimer: NodeJS.Timeout | null = null;

  get isRunning() {
    return this.socket !== null;
  }

  /** Máy đang được gửi thẳng (để test / log). */
  get unicast(): readonly string[] {
    return this.unicastTargets;
  }

  /**
   * Mở socket gửi thẳng (nếu chưa) và trả địa chỉ máy này + cổng để Server báo cho Agent (BROADCAST_START senderHosts /
   * senderPort). Cổng 5006 đang bận → cổng tạm do hệ điều hành cấp (vẫn trả đúng cổng thật).
   */
  async prepareUnicast(): Promise<{ hosts: string[]; port: number }> {
    if (!this.uni) {
      const tryBind = (p: number) =>
        new Promise<dgram.Socket>((resolve, reject) => {
          const s = dgram.createSocket({ type: 'udp4' });
          s.once('error', (e) => {
            try {
              s.close();
            } catch {
              /* đã đóng */
            }
            reject(e);
          });
          s.bind(p, () => {
            s.removeAllListeners('error');
            s.on('error', (err) => console.warn('[broadcast] unicast socket error', err.message));
            s.on('message', () => {}); // RX_HELLO: chỉ để mở tường lửa phía máy trạm – bỏ qua
            resolve(s);
          });
        });
      let s: dgram.Socket;
      try {
        s = await tryBind(UNICAST_PORT);
      } catch {
        s = await tryBind(0);
      }
      this.uni = s;
      this.uniPort = s.address().port;
    }
    return { hosts: localNics().map((n) => n.address).slice(0, 16), port: this.uniPort };
  }

  /** Cập nhật danh sách máy (đổi IP, máy mới vào phòng) mà không mở lại socket. @return số máy được gửi thẳng. */
  setTargets(targets: string[]): number {
    this.unicastTargets = pickUnicastTargets(targets, this.nic, localNics());
    return this.unicastTargets.length;
  }

  /** @return số máy khác mạng được gửi thẳng (v1.8.5: renderer hạ ngân sách băng thông khi > 0). */
  async start(nicAddress: string, group: string, port: number, unicastTargets: string[] = []): Promise<number> {
    if (this.socket && this.ready && this.nic === nicAddress && this.group === group && this.port === port) {
      return this.setTargets(unicastTargets);
    }
    await this.stopMulticast();
    this.nic = nicAddress;
    this.group = group;
    this.port = port;
    this.setTargets(unicastTargets);
    this.frameId = 0;
    await this.prepareUnicast();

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

    if (this.unicastTargets.length) console.log(`[broadcast] gửi thẳng tới ${this.unicastTargets.join(', ')} từ cổng ${this.uniPort}`);
    this.statsTimer = setInterval(() => {
      if (this.framesThisSecond > 0) {
        const mbps = (this.bytesThisSecond * 8) / 1_000_000;
        console.log(
          `[broadcast] ${this.framesThisSecond} fps, ${mbps.toFixed(2)} Mbps → ${this.group}:${this.port}` +
            (this.unicastTargets.length ? ` + gửi thẳng ${this.unicastTargets.length} máy` : ''),
        );
      }
      this.framesThisSecond = 0;
      this.bytesThisSecond = 0;
    }, 1000);
    return this.unicastTargets.length;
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
    const uni = this.uni;
    for (const c of chunks) {
      this.socket.send(c, this.port, this.group);
      this.bytesThisSecond += c.length;
      if (uni) {
        for (const target of this.unicastTargets) {
          uni.send(c, this.port, target);
          this.bytesThisSecond += c.length;
        }
      }
    }
    this.framesThisSecond++;
  }

  private async stopMulticast(): Promise<void> {
    if (this.statsTimer) clearInterval(this.statsTimer);
    this.statsTimer = null;
    const s = this.socket;
    this.socket = null;
    this.ready = false;
    if (s) await new Promise<void>((r) => s.close(() => r()));
  }

  async stop(): Promise<void> {
    await this.stopMulticast();
    this.unicastTargets = [];
    const u = this.uni;
    this.uni = null;
    this.uniPort = 0;
    if (u) await new Promise<void>((r) => u.close(() => r()));
  }
}
