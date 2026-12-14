import { beforeEach, describe, expect, it } from 'vitest';

// localStorage tối giản cho môi trường node.
const mem = new Map<string, string>();
(globalThis as any).localStorage = {
  getItem: (k: string) => mem.get(k) ?? null,
  setItem: (k: string, v: string) => void mem.set(k, v),
  removeItem: (k: string) => void mem.delete(k),
  clear: () => mem.clear(),
};

const { loadSettings, saveSettings } = await import('./settings');

describe('settings (v1.3: bỏ chế độ trình diễn)', () => {
  beforeEach(() => mem.clear());
  it('cài đặt cũ có demoMode → bị bỏ qua, giữ các khóa khác', () => {
    mem.set('labmaster.settings', JSON.stringify({ serverUrl: 'http://10.0.0.5:8080', demoMode: true, theme: 'light' }));
    const s = loadSettings() as unknown as Record<string, unknown>;
    expect(s.demoMode).toBeUndefined();
    // Địa chỉ Server không còn lấy từ cài đặt người dùng (chỉ từ cấu hình triển khai)
    expect(s.serverUrl).toBe('http://localhost:8080');
    expect(s.theme).toBe('light');
  });
  it('lưu không ghi lại demoMode', () => {
    mem.set('labmaster.settings', JSON.stringify({ demoMode: true }));
    saveSettings({ lastRoomId: 2 });
    expect(JSON.parse(mem.get('labmaster.settings')!)).not.toHaveProperty('demoMode');
  });
});
