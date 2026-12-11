// Chuẩn hóa địa chỉ Server. Không dùng `URL` (React Native hỗ trợ không đầy đủ) – tự tách bằng regex.

const URL_RE = /^(https?):\/\/([^/?#\s]+)/i;

/**
 * "192.168.1.10" → "http://192.168.1.10:8080"; "http://pc:9000/abc" → "http://pc:9000".
 * Không ghi cổng → mặc định 8080 (cổng REST của Server, docs/03). Sai định dạng → ném lỗi tiếng Việt.
 */
export function normalizeServerUrl(input: string): string {
  let s = input.trim();
  if (!s) throw new Error('Chưa nhập địa chỉ máy chủ.');
  if (!/^[a-z]+:\/\//i.test(s)) s = 'http://' + s;
  const m = URL_RE.exec(s);
  if (!m) throw new Error('Địa chỉ máy chủ không hợp lệ (vd. 192.168.1.10:8080).');
  const scheme = m[1].toLowerCase();
  let host = m[2].replace(/^.*@/, ''); // bỏ user:pass@ nếu có
  const hostOnly = host.startsWith('[') ? host.slice(0, host.indexOf(']') + 1) : host.split(':')[0];
  if (!hostOnly || !/^[\w.\-[\]:]+$/.test(hostOnly)) throw new Error('Địa chỉ máy chủ không hợp lệ (vd. 192.168.1.10:8080).');
  const portPart = host.slice(hostOnly.length);
  if (portPart) {
    const port = Number(portPart.slice(1));
    if (!/^:\d{1,5}$/.test(portPart) || port < 1 || port > 65535) throw new Error('Cổng máy chủ không hợp lệ.');
  } else if (scheme === 'http') {
    host = hostOnly + ':8080';
  }
  return `${scheme}://${host}`;
}

/** http://host:8080 → ws://host:8080/ws-lab (STOMP thuần, docs/03 Mục 6). */
export function toWsUrl(serverUrl: string): string {
  const m = URL_RE.exec(serverUrl);
  if (!m) throw new Error('Địa chỉ máy chủ không hợp lệ.');
  const ws = m[1].toLowerCase() === 'https' ? 'wss' : 'ws';
  return `${ws}://${m[2]}/ws-lab`;
}
