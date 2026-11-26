import { describe, expect, it } from 'vitest';
import { validSubnet } from './subnet';

describe('validSubnet', () => {
  it('nhận dải IP hợp lệ', () => {
    for (const s of ['192.168.1.0/24', '10.0.0.0/8', '172.16.5.10', '0.0.0.0/0']) expect(validSubnet(s)).toBe(true);
  });
  it('từ chối số > 255, prefix > 32, số 0 thừa, thiếu nhóm', () => {
    for (const s of ['999.1.1.0/24', '192.168.1.256/24', '192.168.1.0/33', '192.168.01.0/24', '192.168.1/24', '192.168.1.0/']) expect(validSubnet(s)).toBe(false);
  });
});

import { ipInSubnet, pickBroadcastNic } from './subnet';

describe('ipInSubnet', () => {
  it('khớp theo prefix, dải không có /n hiểu là /24', () => {
    expect(ipInSubnet('192.168.1.151', '192.168.1.0/24')).toBe(true);
    expect(ipInSubnet('192.168.1.151', '192.168.1.0')).toBe(true);
    expect(ipInSubnet('192.168.2.5', '192.168.1.0/24')).toBe(false);
    expect(ipInSubnet('10.8.3.4', '10.0.0.0/8')).toBe(true);
    expect(ipInSubnet('1.2.3.4', '0.0.0.0/0')).toBe(true);
    expect(ipInSubnet('192.168.1.1', '')).toBe(false);
    expect(ipInSubnet('x', '192.168.1.0/24')).toBe(false);
  });
});

describe('pickBroadcastNic', () => {
  // Đúng danh sách card của máy giảng viên lúc kiểm thử (Wi-Fi + VPN + Tailscale + 2 card VMware)
  const nics = [
    { name: 'tien', address: '10.8.0.1' },
    { name: 'Tailscale', address: '100.73.249.82' },
    { name: 'VMware Network Adapter VMnet1', address: '192.168.110.1' },
    { name: 'VMware Network Adapter VMnet8', address: '192.168.245.1' },
    { name: 'Wi-Fi', address: '192.168.1.151' },
  ];
  it('chọn card thuộc dải IP của phòng', () => {
    expect(pickBroadcastNic(nics, '192.168.1.0/24')?.name).toBe('Wi-Fi');
  });
  it('dải phòng không khớp card nào → không tự đoán khi có nhiều card thật', () => {
    expect(pickBroadcastNic(nics, '172.16.0.0/16')).toBeNull();
  });
  it('chỉ có 1 card thật → chọn nó dù dải phòng khác', () => {
    expect(pickBroadcastNic(nics.filter((n) => n.name !== 'tien'), '172.16.0.0/16')?.name).toBe('Wi-Fi');
  });
  it('bỏ card ảo / VPN và địa chỉ 169.254 (chưa nhận IP)', () => {
    expect(pickBroadcastNic([{ name: 'Ethernet', address: '169.254.10.2' }, { name: 'VMware Network Adapter VMnet8', address: '192.168.245.1' }], '')).toBeNull();
  });
  it('trong dải phòng có cả card ảo lẫn card thật → ưu tiên card thật', () => {
    expect(pickBroadcastNic([{ name: 'vEthernet (Default Switch)', address: '192.168.1.9' }, { name: 'Ethernet', address: '192.168.1.20' }], '192.168.1.0/24')?.name).toBe('Ethernet');
  });
});
