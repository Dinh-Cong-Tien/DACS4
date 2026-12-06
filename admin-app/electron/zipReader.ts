// v1.10 (docs/06 Mục 8): đọc file ZIP tối giản cho "Tải tất cả bài nộp" – không thêm thư viện.
// Hàm thuần (không đụng đĩa): đọc central directory, hỗ trợ phương thức 0 (stored) và 8 (deflate, zlib.inflateRawSync),
// kiểm CRC-32, từ chối tên mục chứa "..", đường dẫn tuyệt đối, ổ đĩa, ký tự ":" hay NUL; không hỗ trợ ZIP64 / mã hóa.
import { inflateRawSync } from 'node:zlib';

export interface ZipEntry {
  /** Đường dẫn tương đối, phân cách bằng "/", đã kiểm an toàn. */
  name: string;
  isDirectory: boolean;
  data: Uint8Array;
}

export interface ZipLimits {
  maxEntries: number;
  maxTotalBytes: number;
}

const DEFAULT_LIMITS: ZipLimits = { maxEntries: 20_000, maxTotalBytes: 4 * 1024 * 1024 * 1024 };

const SIG_EOCD = 0x06054b50;
const SIG_CEN = 0x02014b50;
const SIG_LOC = 0x04034b50;

let CRC_TABLE: Uint32Array | null = null;
export function crc32(buf: Uint8Array): number {
  if (!CRC_TABLE) {
    CRC_TABLE = new Uint32Array(256);
    for (let n = 0; n < 256; n++) {
      let c = n;
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      CRC_TABLE[n] = c >>> 0;
    }
  }
  let crc = 0xffffffff;
  for (let i = 0; i < buf.length; i++) crc = CRC_TABLE[(crc ^ buf[i]) & 0xff] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

/**
 * Chuẩn hóa + kiểm tên mục: "\" → "/", bỏ "./" thừa; null nếu không an toàn
 * (rỗng, tuyệt đối, có ổ đĩa / UNC, có ".." , ":" hoặc ký tự điều khiển).
 */
export function safeEntryName(raw: string): string | null {
  if (!raw || /[\u0000-\u001f]/.test(raw)) return null;
  const s = raw.replace(/\\/g, '/');
  if (s.startsWith('/') || /^[A-Za-z]:/.test(s)) return null;
  const parts = s.split('/').filter((p) => p !== '' && p !== '.');
  if (!parts.length) return null;
  for (const p of parts) {
    if (p === '..' || p.includes(':')) return null;
    // Windows bỏ dấu chấm / khoảng trắng cuối tên → "a.. " có thể thành "a" – chặn luôn tên chỉ gồm chấm/khoảng trắng.
    if (/^[. ]+$/.test(p)) return null;
  }
  return parts.join('/') + (s.endsWith('/') ? '/' : '');
}

function uniqueName(name: string, seen: Set<string>): string {
  if (!seen.has(name.toLowerCase())) return name;
  const slash = name.lastIndexOf('/');
  const dot = name.lastIndexOf('.');
  const cut = dot > slash + 1 ? dot : name.length;
  for (let n = 2; ; n++) {
    const cand = `${name.slice(0, cut)} (${n})${name.slice(cut)}`;
    if (!seen.has(cand.toLowerCase())) return cand;
  }
}

function findEocd(buf: Buffer): number {
  const min = Math.max(0, buf.length - 22 - 0xffff);
  for (let i = buf.length - 22; i >= min; i--) {
    if (buf.readUInt32LE(i) === SIG_EOCD) return i;
  }
  return -1;
}

/** Đọc toàn bộ mục của một file ZIP trong bộ nhớ. Lỗi định dạng / tên không an toàn → throw Error (tiếng Việt). */
export function readZip(input: Uint8Array | ArrayBuffer, limits: ZipLimits = DEFAULT_LIMITS): ZipEntry[] {
  const u8 = input instanceof Uint8Array ? input : new Uint8Array(input);
  const buf = Buffer.from(u8.buffer, u8.byteOffset, u8.byteLength);
  if (buf.length < 22) throw new Error('File zip quá ngắn hoặc hỏng');
  const eocd = findEocd(buf);
  if (eocd < 0) throw new Error('Không tìm thấy mục lục (central directory) của file zip');
  const count = buf.readUInt16LE(eocd + 10);
  const cdSize = buf.readUInt32LE(eocd + 12);
  const cdOffset = buf.readUInt32LE(eocd + 16);
  if (count === 0xffff || cdOffset === 0xffffffff) throw new Error('Không hỗ trợ ZIP64');
  if (count > limits.maxEntries) throw new Error(`File zip có quá nhiều mục (${count})`);
  if (cdOffset + cdSize > eocd) throw new Error('Mục lục file zip không hợp lệ');

  const out: ZipEntry[] = [];
  const seen = new Set<string>();
  let total = 0;
  let p = cdOffset;
  for (let i = 0; i < count; i++) {
    if (p + 46 > buf.length || buf.readUInt32LE(p) !== SIG_CEN) throw new Error('Mục lục file zip bị hỏng');
    const flags = buf.readUInt16LE(p + 8);
    const method = buf.readUInt16LE(p + 10);
    const crc = buf.readUInt32LE(p + 16);
    const compSize = buf.readUInt32LE(p + 20);
    const size = buf.readUInt32LE(p + 24);
    const nameLen = buf.readUInt16LE(p + 28);
    const extraLen = buf.readUInt16LE(p + 30);
    const commentLen = buf.readUInt16LE(p + 32);
    const locOffset = buf.readUInt32LE(p + 42);
    if (p + 46 + nameLen > buf.length) throw new Error('Mục lục file zip bị hỏng');
    const rawName = buf.toString('utf8', p + 46, p + 46 + nameLen);
    p += 46 + nameLen + extraLen + commentLen;

    if (flags & 0x1) throw new Error(`Không hỗ trợ file zip có mật khẩu (${rawName})`);
    if (compSize === 0xffffffff || size === 0xffffffff || locOffset === 0xffffffff) throw new Error('Không hỗ trợ ZIP64');
    const safe = safeEntryName(rawName);
    if (!safe) throw new Error(`Tên mục không an toàn trong file zip: ${rawName}`);
    const isDirectory = safe.endsWith('/');
    // Windows không phân biệt hoa/thường → trùng tên (kể cả khác hoa/thường) thì thêm " (2)", " (3)"… thay vì ghi đè.
    const name = isDirectory ? safe : uniqueName(safe, seen);
    seen.add(name.toLowerCase());
    if (isDirectory) {
      out.push({ name, isDirectory, data: new Uint8Array(0) });
      continue;
    }
    total += size;
    if (total > limits.maxTotalBytes) throw new Error('Dung lượng giải nén vượt giới hạn');

    if (locOffset + 30 > buf.length || buf.readUInt32LE(locOffset) !== SIG_LOC) throw new Error(`Mục ${name} bị hỏng`);
    const start = locOffset + 30 + buf.readUInt16LE(locOffset + 26) + buf.readUInt16LE(locOffset + 28);
    if (start + compSize > buf.length) throw new Error(`Mục ${name} bị cắt cụt`);
    const raw = buf.subarray(start, start + compSize);
    let data: Buffer;
    if (method === 0) {
      if (compSize !== size) throw new Error(`Mục ${name} sai kích thước`);
      data = raw;
    } else if (method === 8) {
      try {
        data = size === 0 ? Buffer.alloc(0) : inflateRawSync(raw, { maxOutputLength: size });
      } catch {
        throw new Error(`Không giải nén được mục ${name}`);
      }
      if (data.length !== size) throw new Error(`Mục ${name} sai kích thước`);
    } else {
      throw new Error(`Không hỗ trợ phương thức nén ${method} (${name})`);
    }
    if (crc32(data) !== crc) throw new Error(`Mục ${name} sai CRC – file zip bị hỏng`);
    out.push({ name, isDirectory, data: new Uint8Array(data.buffer, data.byteOffset, data.byteLength) });
  }
  return out;
}
