import { mkdtemp, mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { checkScanLimits, extractZipTo, isSkippedDir, MAX_BYTES, MAX_FILES, readZipFile, resolveInside, sanitizeFolderName, scanFolder, toZipPath } from './workspaceFiles';
import { makeZip } from './zipTestUtil';

describe('giới hạn & tên', () => {
  it('checkScanLimits', () => {
    expect(checkScanLimits(MAX_FILES, MAX_BYTES)).toBeNull();
    expect(checkScanLimits(MAX_FILES + 1, 10)).toMatch(/2000 file/);
    expect(checkScanLimits(3, MAX_BYTES + 1)).toMatch(/vượt giới hạn 50 MB/);
  });
  it('isSkippedDir không phân biệt hoa thường', () => {
    for (const d of ['node_modules', '.git', 'bin', 'BIN', 'obj', '.vs']) expect(isSkippedDir(d)).toBe(true);
    for (const d of ['src', 'binary', '.vscode', 'objects']) expect(isSkippedDir(d)).toBe(false);
  });
  it('toZipPath dùng "/"', () => {
    expect(toZipPath(['src', 'main.cpp'].join(path.sep))).toBe('src/main.cpp');
  });
  it('resolveInside chặn thoát khỏi thư mục gốc', () => {
    const base = path.resolve(os.tmpdir(), 'lm-base');
    expect(resolveInside(base, 'a/b.zip')).toBe(path.join(base, 'a', 'b.zip'));
    expect(resolveInside(base, '../x')).toBeNull();
    expect(resolveInside(base, 'a/../../x')).toBeNull();
    expect(resolveInside(base, '/etc/x')).toBeNull();
    expect(resolveInside(base, 'C:/x')).toBeNull();
    expect(resolveInside(base, '')).toBeNull();
    expect(resolveInside(base, '.')).toBeNull();
  });
  it('sanitizeFolderName', () => {
    expect(sanitizeFolderName('Lab 3_20261128-0930')).toBe('Lab 3_20261128-0930');
    expect(sanitizeFolderName('a/b\\c:d*?')).toBe('a_b_c_d__');
    expect(sanitizeFolderName('..')).toBe('BaiNop');
    expect(sanitizeFolderName('abc. ')).toBe('abc');
    expect(sanitizeFolderName(42)).toBe('BaiNop');
  });
});

describe('đọc / ghi đĩa', () => {
  let dir: string;
  beforeEach(async () => {
    dir = await mkdtemp(path.join(os.tmpdir(), 'lm-ws-'));
  });
  afterEach(async () => {
    await rm(dir, { recursive: true, force: true });
  });

  it('scanFolder đọc đệ quy, bỏ thư mục build', async () => {
    const root = path.join(dir, 'Lab3');
    await mkdir(path.join(root, 'src'), { recursive: true });
    await mkdir(path.join(root, 'bin', 'Debug'), { recursive: true });
    await mkdir(path.join(root, 'node_modules', 'x'), { recursive: true });
    await writeFile(path.join(root, 'README.txt'), 'de bai');
    await writeFile(path.join(root, 'src', 'main.cpp'), 'int main(){}');
    await writeFile(path.join(root, 'bin', 'Debug', 'a.exe'), 'MZ');
    await writeFile(path.join(root, 'node_modules', 'x', 'i.js'), '1');
    const r = await scanFolder(root);
    if ('error' in r) throw new Error(r.error);
    expect(r.name).toBe('Lab3');
    expect(r.files.map((f) => f.path).sort()).toEqual(['README.txt', 'src/main.cpp']);
    const main = r.files.find((f) => f.path === 'src/main.cpp')!;
    expect(Buffer.from(main.data).toString()).toBe('int main(){}');
  });

  it('scanFolder: thư mục rỗng → lỗi', async () => {
    await mkdir(path.join(dir, 'bin'));
    await writeFile(path.join(dir, 'bin', 'x'), '1');
    const r = await scanFolder(dir);
    expect('error' in r && r.error).toMatch(/không có file/);
  });

  it('readZipFile trả tên + dữ liệu', async () => {
    const f = path.join(dir, 'De.zip');
    await writeFile(f, makeZip([{ name: 'a.txt', data: 'x' }]));
    const r = await readZipFile(f);
    if ('error' in r) throw new Error(r.error);
    expect(r.name).toBe('De.zip');
    expect(r.data.byteLength).toBeGreaterThan(22);
  });

  it('extractZipTo giải nén vào <dir>/<tên>, trùng thư mục → (2)', async () => {
    const z = makeZip([
      { name: 'DanhSach.csv', data: 'csv' },
      { name: '2251220001_Nguyen Van An_Lab 3.zip', data: 'PK', method: 0 },
      { name: 'sub/x.txt', data: 'x' },
    ]);
    const ab = z.buffer.slice(z.byteOffset, z.byteOffset + z.byteLength) as ArrayBuffer;
    const r1 = await extractZipTo(dir, 'Lab 3_20261128-0930', ab);
    expect(r1.path).toBe(path.join(dir, 'Lab 3_20261128-0930'));
    expect(r1.count).toBe(3);
    expect((await readdir(r1.path)).sort()).toEqual(['2251220001_Nguyen Van An_Lab 3.zip', 'DanhSach.csv', 'sub']);
    expect(await readFile(path.join(r1.path, 'sub', 'x.txt'), 'utf8')).toBe('x');
    const r2 = await extractZipTo(dir, 'Lab 3_20261128-0930', ab);
    expect(r2.path).toBe(path.join(dir, 'Lab 3_20261128-0930 (2)'));
  });

  it('extractZipTo không ghi gì khi zip có mục nguy hiểm', async () => {
    const z = makeZip([{ name: '../evil.txt', data: 'x' }]);
    await expect(extractZipTo(dir, 'out', z.buffer as ArrayBuffer)).rejects.toThrow(/không an toàn/);
    expect(await readdir(dir)).toEqual([]);
  });
});
