import { describe, expect, it } from 'vitest';
import { crc32, readZip, safeEntryName } from './zipReader';
import { makeZip } from './zipTestUtil';

const text = (u: Uint8Array) => Buffer.from(u).toString('utf8');

describe('crc32', () => {
  it('khớp giá trị chuẩn', () => {
    expect(crc32(Buffer.from('123456789'))).toBe(0xcbf43926);
    expect(crc32(new Uint8Array(0))).toBe(0);
  });
});

describe('safeEntryName', () => {
  it('chuẩn hóa dấu phân cách và bỏ "./"', () => {
    expect(safeEntryName('a\\b\\c.cpp')).toBe('a/b/c.cpp');
    expect(safeEntryName('./src//main.cpp')).toBe('src/main.cpp');
    expect(safeEntryName('src/')).toBe('src/');
    expect(safeEntryName('Bài 1/Nguyễn Văn An.zip')).toBe('Bài 1/Nguyễn Văn An.zip');
  });
  it('từ chối đường dẫn thoát ra ngoài / tuyệt đối', () => {
    for (const bad of ['', '../x', 'a/../../x', '/etc/passwd', '\\\\server\\share\\x', 'C:\\Windows\\x', 'c:x', 'a/b:stream', 'a/\u0000b', '..', 'a/.. /b', '...']) {
      expect(safeEntryName(bad), bad).toBeNull();
    }
  });
});

describe('readZip', () => {
  it('đọc mục stored và deflate, giữ thư mục', () => {
    const zip = makeZip([
      { name: 'DanhSach.csv', data: '\uFEFFMáy,Mã\r\nPC01,2251220001', method: 8 },
      { name: 'sub/', data: '', method: 0 },
      { name: 'sub/a.zip', data: 'PK-stored', method: 0 },
      { name: 'empty.txt', data: '', method: 8 },
    ]);
    const r = readZip(zip);
    expect(r.map((e) => [e.name, e.isDirectory])).toEqual([
      ['DanhSach.csv', false],
      ['sub/', true],
      ['sub/a.zip', false],
      ['empty.txt', false],
    ]);
    expect(text(r[0].data)).toBe('\uFEFFMáy,Mã\r\nPC01,2251220001');
    expect(text(r[2].data)).toBe('PK-stored');
    expect(r[3].data.length).toBe(0);
  });

  it('nhận ArrayBuffer và dữ liệu lớn', () => {
    const big = Buffer.alloc(300_000, 'abc');
    const zip = makeZip([{ name: 'big.bin', data: big }]);
    const ab = zip.buffer.slice(zip.byteOffset, zip.byteOffset + zip.byteLength) as ArrayBuffer;
    expect(readZip(ab)[0].data.length).toBe(300_000);
  });

  it('trùng tên (không phân biệt hoa thường) → thêm (2)', () => {
    const r = readZip(makeZip([{ name: 'A.zip', data: '1' }, { name: 'a.zip', data: '2' }, { name: 'noext', data: '3' }, { name: 'NOEXT', data: '4' }]));
    expect(r.map((e) => e.name)).toEqual(['A.zip', 'a (2).zip', 'noext', 'NOEXT (2)']);
  });

  it('từ chối zip slip', () => {
    expect(() => readZip(makeZip([{ name: '../evil.txt', data: 'x' }]))).toThrow(/không an toàn/);
    expect(() => readZip(makeZip([{ name: 'C:/evil.txt', data: 'x' }]))).toThrow(/không an toàn/);
  });

  it('từ chối CRC sai, mã hóa, phương thức lạ, file không phải zip', () => {
    expect(() => readZip(makeZip([{ name: 'a.txt', data: 'hello', crc: 1 }]))).toThrow(/CRC/);
    expect(() => readZip(makeZip([{ name: 'a.txt', data: 'hello', flags: 1 }]))).toThrow(/mật khẩu/);
    const z = makeZip([{ name: 'a.txt', data: 'hello', method: 0 }]);
    // đổi method trong central directory thành 12 (bzip2)
    const buf = Buffer.from(z);
    const cen = buf.indexOf(Buffer.from([0x50, 0x4b, 0x01, 0x02]));
    buf.writeUInt16LE(12, cen + 10);
    expect(() => readZip(buf)).toThrow(/phương thức/);
    expect(() => readZip(Buffer.from('not a zip file at all, definitely not'))).toThrow();
    expect(() => readZip(new Uint8Array(5))).toThrow(/quá ngắn/);
  });

  it('khai báo kích thước nhỏ hơn thực tế (zip bomb) → lỗi', () => {
    const z = makeZip([{ name: 'a.txt', data: 'x'.repeat(10_000) }]);
    const buf = Buffer.from(z);
    const cen = buf.indexOf(Buffer.from([0x50, 0x4b, 0x01, 0x02]));
    buf.writeUInt32LE(10, cen + 24);
    expect(() => readZip(buf)).toThrow();
  });

  it('giới hạn số mục và dung lượng', () => {
    const z = makeZip([{ name: 'a', data: '12345' }, { name: 'b', data: '12345' }]);
    expect(() => readZip(z, { maxEntries: 1, maxTotalBytes: 1e9 })).toThrow(/quá nhiều mục/);
    expect(() => readZip(z, { maxEntries: 10, maxTotalBytes: 8 })).toThrow(/vượt giới hạn/);
  });
});
