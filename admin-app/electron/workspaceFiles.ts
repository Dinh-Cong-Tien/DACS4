// v1.10 (docs/06 Mục 8): đọc thư mục đề / file zip đề và ghi bài nộp ra thư mục người dùng chọn – chạy ở main process.
// Phần thuần (giới hạn, tên thư mục bỏ qua, ghép đường dẫn an toàn) tách riêng để có test.
import { mkdir, readdir, readFile, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { readZip, type ZipEntry } from './zipReader';

export const MAX_FILES = 2000;
export const MAX_BYTES = 50 * 1024 * 1024;
/** Thư mục build / IDE / VCS không gửi lên Server. */
export const SKIP_DIRS = ['node_modules', '.git', 'bin', 'obj', '.vs'];

export const isSkippedDir = (name: string) => SKIP_DIRS.includes(name.toLowerCase());

const mb = (n: number) => `${Math.round((n / 1024 / 1024) * 10) / 10} MB`.replace('.', ',');

/** Kiểm giới hạn nguồn đề (≤ 2 000 file, ≤ 50 MB); vượt → thông báo lỗi tiếng Việt, ổn → null. */
export function checkScanLimits(fileCount: number, totalBytes: number): string | null {
  if (fileCount > MAX_FILES) return `Thư mục có hơn ${MAX_FILES} file (đã bỏ qua node_modules, .git, bin, obj, .vs). Hãy chọn thư mục nhỏ hơn hoặc nén thành .zip.`;
  if (totalBytes > MAX_BYTES) return `Thư mục nặng ${mb(totalBytes)}, vượt giới hạn ${mb(MAX_BYTES)}.`;
  return null;
}

/** Đường dẫn tương đối theo chuẩn gửi Server: phân cách "/" (Windows dùng "\"). */
export const toZipPath = (rel: string) => rel.split(path.sep).join('/').replace(/\\/g, '/');

/**
 * Ghép `rel` ("a/b.cpp") vào thư mục gốc; trả null nếu kết quả thoát ra ngoài gốc (.., tuyệt đối, ổ đĩa khác).
 */
export function resolveInside(base: string, rel: string): string | null {
  if (!rel || path.isAbsolute(rel) || /^[A-Za-z]:/.test(rel)) return null;
  const root = path.resolve(base);
  const target = path.resolve(root, ...rel.split('/').filter(Boolean));
  const withSep = root.endsWith(path.sep) ? root : root + path.sep;
  return target.startsWith(withSep) ? target : null;
}

/** Tên thư mục con do renderer đề nghị → bỏ ký tự cấm của Windows, không cho "..", ≤ 80 ký tự. */
export function sanitizeFolderName(name: unknown, fallback = 'BaiNop'): string {
  const s = typeof name === 'string' ? name.replace(/[<>:"/\\|?*\u0000-\u001f]/g, '_').trim().slice(0, 80).replace(/[. ]+$/g, '') : '';
  return !s || /^\.+$/.test(s) ? fallback : s;
}

const toArrayBuffer = (b: Buffer): ArrayBuffer => b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer;

export type FolderPick = { name: string; files: { path: string; data: ArrayBuffer }[] } | { error: string };

/** Đọc đệ quy thư mục đề: bỏ SKIP_DIRS và liên kết tượng trưng, dừng ngay khi vượt giới hạn (trước khi đọc nội dung). */
export async function scanFolder(root: string): Promise<FolderPick> {
  const found: { abs: string; rel: string }[] = [];
  let total = 0;
  const walk = async (dir: string): Promise<string | null> => {
    const items = await readdir(dir, { withFileTypes: true });
    for (const it of items) {
      const abs = path.join(dir, it.name);
      if (it.isSymbolicLink()) continue;
      if (it.isDirectory()) {
        if (isSkippedDir(it.name)) continue;
        const err = await walk(abs);
        if (err) return err;
      } else if (it.isFile()) {
        total += (await stat(abs)).size;
        found.push({ abs, rel: toZipPath(path.relative(root, abs)) });
        const err = checkScanLimits(found.length, total);
        if (err) return err;
      }
    }
    return null;
  };
  const err = await walk(root);
  if (err) return { error: err };
  if (!found.length) return { error: 'Thư mục không có file nào (sau khi bỏ node_modules, .git, bin, obj, .vs).' };
  const files: { path: string; data: ArrayBuffer }[] = [];
  for (const f of found) files.push({ path: f.rel, data: toArrayBuffer(await readFile(f.abs)) });
  return { name: path.basename(root), files };
}

export type ZipPick = { name: string; data: ArrayBuffer } | { error: string };

export async function readZipFile(file: string): Promise<ZipPick> {
  const size = (await stat(file)).size;
  if (size > MAX_BYTES) return { error: `File zip nặng ${mb(size)}, vượt giới hạn ${mb(MAX_BYTES)}.` };
  return { name: path.basename(file), data: toArrayBuffer(await readFile(file)) };
}

/** Thư mục chưa tồn tại: `<dir>/<name>`, rồi `<name> (2)`, `<name> (3)`… */
async function freshDir(dir: string, name: string): Promise<string> {
  for (let n = 1; ; n++) {
    const cand = path.join(dir, n === 1 ? name : `${name} (${n})`);
    try {
      await stat(cand);
    } catch {
      return cand;
    }
  }
}

/** Giải nén submissions.zip của Server vào `<dir>/<name>/`; chỉ ghi file bên trong thư mục đó. */
export async function extractZipTo(dir: string, name: string, zip: ArrayBuffer): Promise<{ path: string; count: number }> {
  const entries: ZipEntry[] = readZip(zip);
  const outDir = await freshDir(dir, sanitizeFolderName(name));
  await mkdir(outDir, { recursive: true });
  let count = 0;
  for (const e of entries) {
    const target = resolveInside(outDir, e.name.replace(/\/$/, ''));
    if (!target) throw new Error(`Tên mục không an toàn: ${e.name}`);
    if (e.isDirectory) {
      await mkdir(target, { recursive: true });
      continue;
    }
    await mkdir(path.dirname(target), { recursive: true });
    await writeFile(target, e.data, { flag: 'wx' });
    count++;
  }
  return { path: outDir, count };
}
