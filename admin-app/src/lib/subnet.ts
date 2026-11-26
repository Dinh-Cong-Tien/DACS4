/** Dải IP phòng: "a.b.c.d" hoặc "a.b.c.d/n" – mỗi số 0–255 (không số 0 thừa ở đầu), n 0–32. Khớp Server AdminService.validSubnet. */
export function validSubnet(s: string): boolean {
  const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})(?:\/(\d{1,2}))?$/.exec(s);
  if (!m) return false;
  for (const part of m.slice(1, 5)) {
    if (part.length > 1 && part.startsWith('0')) return false;
    if (Number(part) > 255) return false;
  }
  return m[5] === undefined || Number(m[5]) <= 32;
}

const ipToInt = (ip: string): number | null => {
  const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(ip.trim());
  if (!m) return null;
  const p = m.slice(1, 5).map(Number);
  if (p.some((x) => x > 255)) return null;
  return ((p[0] << 24) | (p[1] << 16) | (p[2] << 8) | p[3]) >>> 0;
};

/** ip có nằm trong dải phòng không. Dải không ghi "/n" (vd. "192.168.1.0") được hiểu là /24 như cách nhập thường gặp. */
export function ipInSubnet(ip: string, subnet: string): boolean {
  if (!subnet || !validSubnet(subnet.trim())) return false;
  const [base, pre] = subnet.trim().split('/');
  const prefix = pre === undefined ? 24 : Number(pre);
  const a = ipToInt(ip), b = ipToInt(base);
  if (a === null || b === null) return false;
  const mask = prefix === 0 ? 0 : (0xffffffff << (32 - prefix)) >>> 0;
  return ((a & mask) >>> 0) === ((b & mask) >>> 0);
}

/** Card ảo / VPN – gói Multicast phát ra đây thì máy trong phòng không nhận được. */
export const VIRTUAL_NIC = /vmware|virtualbox|vbox|hyper-v|vethernet|wsl|docker|tailscale|zerotier|radmin|hamachi|openvpn|wireguard|vpn|tap-|tap\b|tun\b|loopback|bluetooth|npcap/i;

/**
 * Chọn card mạng để trình chiếu khi người dùng chưa chọn (hoặc card đã lưu không còn):
 * 1) card có IP thuộc dải IP của phòng; 2) nếu không có, và chỉ có đúng 1 card "thật" (không phải card ảo / VPN) → card đó.
 * Không chắc chắn → null (để người dùng tự chọn trong Cài đặt).
 */
export function pickBroadcastNic<T extends { name: string; address: string }>(nics: T[], roomSubnet: string | null | undefined): T | null {
  const inRoom = nics.filter((n) => ipInSubnet(n.address, roomSubnet ?? ''));
  if (inRoom.length >= 1) return inRoom.find((n) => !VIRTUAL_NIC.test(n.name)) ?? inRoom[0];
  const real = nics.filter((n) => !VIRTUAL_NIC.test(n.name) && !n.address.startsWith('169.254.'));
  return real.length === 1 ? real[0] : null;
}
