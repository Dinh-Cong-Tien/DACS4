import { describe, expect, it } from 'vitest';
import { createLatest } from './latest';

const deferred = <T,>() => {
  let resolve!: (v: T) => void;
  let reject!: (e: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
};

describe('createLatest', () => {
  it('phản hồi cũ về sau không ghi đè phản hồi mới (đổi khoảng 1h → 7d nhanh)', async () => {
    const l = createLatest();
    const applied: string[] = [];
    const slow = deferred<string>();
    const fast = deferred<string>();
    const p1 = l.run(() => slow.promise, (v) => applied.push(v));
    const p2 = l.run(() => fast.promise, (v) => applied.push(v));
    fast.resolve('7d');
    slow.resolve('1h');
    expect(await p2).toBe(true);
    expect(await p1).toBe(false);
    expect(applied).toEqual(['7d']);
  });

  it('lỗi của request cũ bị bỏ qua, lỗi của request mới được báo', async () => {
    const l = createLatest();
    const errs: unknown[] = [];
    const old = deferred<number>();
    const p1 = l.run(() => old.promise, () => {}, (e) => errs.push(e));
    const p2 = l.run(() => Promise.reject(new Error('mới')), () => {}, (e) => errs.push(e));
    old.reject(new Error('cũ'));
    await Promise.all([p1, p2]);
    expect(errs.map((e) => (e as Error).message)).toEqual(['mới']);
  });

  it('cancel() bỏ kết quả đang chờ (unmount)', async () => {
    const l = createLatest();
    const d = deferred<number>();
    let got: number | null = null;
    const p = l.run(() => d.promise, (v) => (got = v));
    l.cancel();
    d.resolve(5);
    expect(await p).toBe(false);
    expect(got).toBeNull();
  });
});
