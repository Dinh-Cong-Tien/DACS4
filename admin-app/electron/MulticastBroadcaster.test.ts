import dgram from 'node:dgram';
import { describe, expect, it } from 'vitest';
import { MulticastBroadcaster, inSubnet, pickUnicastTargets } from './MulticastBroadcaster';

const NICS = [
  { address: '192.168.1.151', netmask: '255.255.255.0' }, // Wi-Fi
  { address: '100.73.249.82', netmask: '255.255.255.255' }, // Tailscale (/32)
];

describe('inSubnet', () => {
  it('cùng / khác mạng', () => {
    expect(inSubnet('192.168.1.20', '192.168.1.151', '255.255.255.0')).toBe(true);
    expect(inSubnet('192.168.2.20', '192.168.1.151', '255.255.255.0')).toBe(false);
    expect(inSubnet('100.125.79.53', '100.73.249.82', '255.255.255.255')).toBe(false);
    expect(inSubnet('x', '192.168.1.151', '255.255.255.0')).toBe(false);
  });
});

describe('pickUnicastTargets (docs/01 Mục 7.2)', () => {
  it('phát trên Wi-Fi: máy cùng LAN nhận multicast, máy Tailscale được gửi thẳng', () => {
    expect(pickUnicastTargets(['192.168.1.20', '100.125.79.53', '192.168.1.21'], '192.168.1.151', NICS)).toEqual(['100.125.79.53']);
  });
  it('chọn card Tailscale: mọi máy (kể cả trong LAN) đều được gửi thẳng vì multicast không đi qua Tailscale', () => {
    expect(pickUnicastTargets(['100.125.79.53', '192.168.1.20'], '100.73.249.82', NICS)).toEqual(['100.125.79.53', '192.168.1.20']);
  });
  it('bỏ loopback, IP của chính card phát, IP sai, trùng', () => {
    expect(pickUnicastTargets(['127.0.0.1', '100.73.249.82', 'abc', '', '10.8.0.2', '10.8.0.2'], '100.73.249.82', NICS)).toEqual(['10.8.0.2']);
  });
  it('chưa chọn card: máy thuộc bất kỳ mạng nào của máy này coi như cùng LAN', () => {
    expect(pickUnicastTargets(['192.168.1.20', '100.125.79.53'], '', NICS)).toEqual(['100.125.79.53']);
  });
});

describe('MulticastBroadcaster gửi thẳng', () => {
  it('máy nhận khác mạng nhận đủ mảnh của frame qua unicast, gói chào RX_HELLO không làm lỗi', async () => {
    const rx = dgram.createSocket('udp4');
    const got: Buffer[] = [];
    rx.on('message', (m) => got.push(m));
    await new Promise<void>((r) => rx.bind(0, '127.0.0.1', () => r()));
    const port = rx.address().port;

    const b = new MulticastBroadcaster();
    const info = await b.prepareUnicast();
    expect(info.port).toBeGreaterThan(0);
    // giả lập máy trạm gửi gói chào tới socket gửi thẳng
    rx.send(Buffer.from([0x4c, 0x48, 0x01, 0x00]), info.port, '127.0.0.1');
    // 127.x bị bỏ khỏi danh sách → ép đích loopback để thử đường gửi trong test
    await b.start('', '239.255.42.99', port, []);
    (b as unknown as { unicastTargets: string[] }).unicastTargets = ['127.0.0.1'];
    const jpeg = new Uint8Array(3000).fill(7);
    b.sendFrame(jpeg);
    await new Promise((r) => setTimeout(r, 300));
    await b.stop();
    rx.close();
    const data = got.filter((m) => m.readUInt16BE(0) === 0x4c42 && m.readUInt16BE(6) < m.readUInt16BE(8));
    expect(data.length).toBe(3); // 3000 B = 3 mảnh dữ liệu (+ parity)
    expect(data.reduce((n, m) => n + m.length - 12, 0)).toBe(3000);
  });
});
