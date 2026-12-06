import { describe, expect, it } from 'vitest';
import { preselectSource, screenLabel, toChoice, type CaptureSource } from './captureSources';

const src = (id: string, kind: 'screen' | 'window', name: string, displayId?: string): CaptureSource => ({ id, kind, name, thumbnail: '', displayId });
const list = [src('screen:1:0', 'screen', 'Screen 1', '111'), src('screen:2:0', 'screen', 'Screen 2', '222'), src('window:9:0', 'window', 'Bài giảng.pptx - PowerPoint')];

describe('preselectSource', () => {
  it('nguồn đã nhớ còn → chọn lại theo loại + tên', () => {
    expect(preselectSource(list, { kind: 'window', name: 'Bài giảng.pptx - PowerPoint' })?.id).toBe('window:9:0');
    expect(preselectSource(list, { kind: 'screen', name: 'Screen 2' })?.id).toBe('screen:2:0');
  });
  it('nguồn đã nhớ không còn / chưa nhớ → màn hình đầu tiên (màn hình chính)', () => {
    expect(preselectSource(list, { kind: 'window', name: 'Đã đóng' })?.id).toBe('screen:1:0');
    expect(preselectSource(list, null)?.id).toBe('screen:1:0');
  });
  it('trùng tên nhưng khác loại → không chọn', () => {
    expect(preselectSource(list, { kind: 'window', name: 'Screen 2' })?.id).toBe('screen:1:0');
  });
  it('danh sách rỗng → null; chỉ có cửa sổ → cửa sổ đầu', () => {
    expect(preselectSource([], null)).toBeNull();
    expect(preselectSource([list[2]], null)?.id).toBe('window:9:0');
  });
});

describe('screenLabel / toChoice', () => {
  it('1 màn hình → "Toàn màn hình"; nhiều → đánh số, màn hình đầu là chính', () => {
    expect(screenLabel(0, 1)).toBe('Toàn màn hình');
    expect(screenLabel(0, 2)).toBe('Màn hình 1 (chính)');
    expect(screenLabel(1, 2)).toBe('Màn hình 2');
  });
  it('toChoice bỏ ảnh thu nhỏ, giữ displayId', () => {
    expect(toChoice(list[1])).toEqual({ id: 'screen:2:0', name: 'Screen 2', kind: 'screen', displayId: '222' });
  });
});
