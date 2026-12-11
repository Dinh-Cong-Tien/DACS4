import { describe, expect, it } from 'vitest';
import { matchesText } from './textSearch';

describe('matchesText (v1.19)', () => {
  it('bỏ dấu tiếng Việt, không phân biệt hoa thường', () => {
    expect(matchesText('nguyen', ['gv01', 'Nguyễn Văn An'])).toBe(true);
    expect(matchesText('ĐỨC', ['Trần Minh Đức'])).toBe(true);
    expect(matchesText('duc', ['Trần Minh Đức'])).toBe(true);
  });
  it('dạng tổ hợp (NFD) khớp dữ liệu dựng sẵn (NFC)', () => {
    expect(matchesText('Nguyễn'.normalize('NFD'), ['Nguyễn Văn An'.normalize('NFC')])).toBe(true);
  });
  it('truy vấn rỗng / giá trị null', () => {
    expect(matchesText('  ', [])).toBe(true);
    expect(matchesText('pc', [null, undefined])).toBe(false);
    expect(matchesText('pc-0', [null, 'PC-05'])).toBe(true);
  });
});
