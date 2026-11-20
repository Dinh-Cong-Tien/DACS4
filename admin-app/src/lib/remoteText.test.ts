import { describe, expect, it } from 'vitest';
import { REMOTE_TEXT_MAX, chunkRemoteText, fmtRes } from './remoteText';

describe('gửi văn bản điều khiển từ xa (v1.7)', () => {
  it('cắt theo 500 ký tự, CRLF → LF, giới hạn tổng', () => {
    expect(chunkRemoteText('')).toEqual([]);
    expect(chunkRemoteText('a\r\nb\rc')).toEqual(['a\nb\nc']);
    const parts = chunkRemoteText('x'.repeat(1200));
    expect(parts.map((p) => p.length)).toEqual([500, 500, 200]);
    expect(chunkRemoteText('y'.repeat(REMOTE_TEXT_MAX + 50)).join('').length).toBe(REMOTE_TEXT_MAX);
  });
  it('không cắt đôi emoji (cặp surrogate)', () => {
    const t = 'a'.repeat(499) + '😀b';
    const parts = chunkRemoteText(t);
    expect(parts[0].length).toBe(499);
    expect(parts[1]).toBe('😀b');
  });
  it('fmtRes', () => expect(fmtRes(1152, 720)).toBe('1152 × 720'));
});
