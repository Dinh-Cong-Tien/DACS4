import { describe, expect, it } from 'vitest';
import { REMOTE_TEXT_MAX, chunkRemoteText, clampClipboardText, fmtRes, monitorLabel } from './remoteText';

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

describe('clipboard & màn hình (v1.12)', () => {
  it('văn bản ngắn giữ nguyên', () => {
    expect(clampClipboardText('xin chào')).toEqual({ text: 'xin chào', truncated: false });
  });
  it('cắt theo số ký tự và theo byte UTF-8 của thân JSON', () => {
    expect(clampClipboardText('a'.repeat(20), 10, 1000)).toEqual({ text: 'a'.repeat(10), truncated: true });
    const r = clampClipboardText('ệ'.repeat(30_000)); // 3 byte / ký tự → 90 KB
    expect(r.truncated).toBe(true);
    expect(new TextEncoder().encode(JSON.stringify({ text: r.text })).length).toBeLessThanOrEqual(60_000);
    expect(r.text.length).toBeGreaterThan(19_000);
  });
  it('không cắt đôi emoji', () => {
    const r = clampClipboardText('😀'.repeat(10), 5, 1000);
    expect(r.text).toBe('😀😀');
  });
  it('nhãn màn hình', () => {
    expect(monitorLabel({ index: 0, width: 1920, height: 1080, primary: true })).toBe('Màn hình 1 · 1920 × 1080 · chính');
    expect(monitorLabel({ index: 1, width: 1600, height: 900 })).toBe('Màn hình 2 · 1600 × 900');
  });
});
