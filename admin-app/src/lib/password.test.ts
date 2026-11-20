import { describe, expect, it } from 'vitest';
import { mapPasswordError, passwordStrength, validatePasswordChange } from './password';

describe('validatePasswordChange', () => {
  it('báo lỗi theo từng ô', () => {
    expect(validatePasswordChange('', 'abcdefgh', 'abcdefgh')).toEqual({ current: 'Nhập mật khẩu hiện tại.' });
    expect(validatePasswordChange('old', 'short', 'short').next).toMatch(/8–72/);
    expect(validatePasswordChange('old', 'x'.repeat(73), 'x'.repeat(73)).next).toMatch(/8–72/);
    expect(validatePasswordChange('samesame', 'samesame', 'samesame').next).toMatch(/khác/);
    expect(validatePasswordChange('old', 'newpassword', 'newpassw0rd')).toEqual({ confirm: 'Mật khẩu nhập lại không khớp.' });
    expect(validatePasswordChange('old', 'newpassword', '')).toEqual({ confirm: 'Nhập lại mật khẩu mới.' });
    expect(validatePasswordChange('old', 'newpassword', 'newpassword')).toEqual({});
  });
  it('bỏ trống cả 3 ô → 3 lỗi', () => {
    expect(Object.keys(validatePasswordChange('', '', ''))).toEqual(['current', 'next', 'confirm']);
  });
});

describe('mapPasswordError', () => {
  it('400 sai mật khẩu hiện tại → ô hiện tại; 400 khác → ô mới; 429 → thông báo chung', () => {
    expect(mapPasswordError(400, 'Mật khẩu hiện tại không đúng')).toEqual({ field: 'current', message: 'Mật khẩu hiện tại không đúng' });
    expect(mapPasswordError(400, 'Mật khẩu mới phải dài 8–72 ký tự').field).toBe('next');
    const r = mapPasswordError(429, 'Too many');
    expect(r.field).toBeNull();
    expect(r.message).toMatch(/quá nhiều lần/);
    expect(mapPasswordError(0, 'Không kết nối được tới máy chủ.')).toEqual({ field: null, message: 'Không kết nối được tới máy chủ.' });
  });
});

describe('passwordStrength', () => {
  it('trống / ngắn / đạt / mạnh', () => {
    expect(passwordStrength('')).toBe(0);
    expect(passwordStrength('abc')).toBe(1);
    expect(passwordStrength('abcdefgh')).toBe(2);
    expect(passwordStrength('MatKhau@2026')).toBe(3);
  });
});
