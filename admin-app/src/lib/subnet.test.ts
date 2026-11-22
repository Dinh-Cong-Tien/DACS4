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
