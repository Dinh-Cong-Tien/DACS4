// v1.7 – "Gửi văn bản" trong điều khiển từ xa: Agent gõ bằng KEYEVENTF_UNICODE, mỗi sự kiện ≤ 500 ký tự (Server chuyển
// nguyên văn, giới hạn 4 KB / tin STOMP). Văn bản dài được cắt thành nhiều phần, không cắt đôi cặp surrogate (emoji).
export const REMOTE_TEXT_CHUNK = 500;
export const REMOTE_TEXT_MAX = 5000;

export function chunkRemoteText(text: string, size = REMOTE_TEXT_CHUNK): string[] {
  const t = text.replace(/\r\n?/g, '\n').slice(0, REMOTE_TEXT_MAX);
  const out: string[] = [];
  let i = 0;
  while (i < t.length) {
    let end = Math.min(t.length, i + size);
    const last = t.charCodeAt(end - 1);
    if (end < t.length && last >= 0xd800 && last <= 0xdbff) end--; // giữ nguyên cặp surrogate
    out.push(t.slice(i, end));
    i = end;
  }
  return out;
}

/** Độ phân giải khung hình → chuỗi hiển thị "1152 × 720". */
export const fmtRes = (w: number, h: number) => `${w} × ${h}`;
