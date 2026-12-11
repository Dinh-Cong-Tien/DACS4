import { describe, expect, it } from 'vitest';
import { PX_PER_NOTCH, wheelNotches } from './wheel';

describe('wheelNotches (v1.19)', () => {
  it('chuột thường: 1 sự kiện 100 px = 1 nấc, hướng theo Windows (xuống = âm)', () => {
    expect(wheelNotches(0, 100, 0, 800)).toEqual({ notches: -1, rest: 0 });
    expect(wheelNotches(0, -100, 0, 800)).toEqual({ notches: 1, rest: 0 });
  });

  it('touchpad: 40 sự kiện 5 px = 2 nấc (trước đây 40 nấc)', () => {
    let acc = 0;
    let total = 0;
    for (let i = 0; i < 40; i++) {
      const r = wheelNotches(acc, 5, 0, 800);
      acc = r.rest;
      total += r.notches;
    }
    expect(total).toBe(-2);
    expect(acc).toBe(0);
  });

  it('giữ phần dư, đổi chiều thì trừ dần', () => {
    const a = wheelNotches(0, 150, 0, 800);
    expect(a).toEqual({ notches: -1, rest: 50 });
    const b = wheelNotches(a.rest, -60, 0, 800);
    expect(b).toEqual({ notches: 0, rest: -10 });
  });

  it('deltaMode dòng / trang', () => {
    expect(wheelNotches(0, 3, 1, 800).notches).toBe(-1); // 120 px
    expect(wheelNotches(0, 1, 2, 800).notches).toBe(-Math.trunc(800 / PX_PER_NOTCH));
  });
});
