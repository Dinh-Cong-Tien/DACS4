// v1.8 – Danh sách lớp, mã phòng, phòng chờ (docs/03 Mục 14): hàm thuần cho trang Lớp học, banner buổi và báo cáo.
// Nhập danh sách: dán từ Excel (Tab), CSV (dấu phẩy / chấm phẩy) hoặc đọc file .csv/.xlsx → cùng một bộ phân tích
// `parseRosterTable` (tự nhận dòng tiêu đề, cột STT, cột "Họ" + "Tên" tách rời; cắt khoảng trắng; dòng trùng mã → bỏ dòng sau).
import type { Participant, RosterReport, RosterRow, RosterStatus } from '../api/types';
import type { Tone } from '../components/ui';

/** Giống Server: 1–20 ký tự chữ, số, . _ - (lưu chữ hoa). */
export const STUDENT_CODE_RE = /^[A-Za-z0-9._-]{1,20}$/;
export const FULL_NAME_MAX = 100;
export const IMPORT_MAX = 1000;
export const CLASS_NAME_MAX = 100;

export interface ParsedStudent {
  /** Số dòng trong nội dung dán / file (1-based). */
  line: number;
  studentCode: string;
  fullName: string;
}
export interface RejectedStudent extends ParsedStudent {
  reason: string;
}
export interface RosterParse {
  /** Dòng hợp lệ, không trùng – gửi lên Server. */
  rows: ParsedStudent[];
  /** Dòng sai định dạng (thiếu mã / họ tên, mã có ký tự lạ…). */
  invalid: RejectedStudent[];
  /** Dòng trùng mã với một dòng phía trên (Server cũng bỏ dòng sau). */
  duplicates: RejectedStudent[];
  /** Dòng tiêu đề đã nhận ra và bỏ qua (số dòng), null = không có. */
  headerLine: number | null;
}

// ---------------- Tách cột ----------------

/** Tách 1 dòng theo dấu phân cách, hiểu ngoặc kép kiểu CSV ("Nguyễn, Văn" → 1 ô; "" → "). */
export function splitDelimited(line: string, delim: string): string[] {
  const out: string[] = [];
  let cur = '';
  let quoted = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (quoted) {
      if (ch === '"') {
        if (line[i + 1] === '"') {
          cur += '"';
          i++;
        } else quoted = false;
      } else cur += ch;
    } else if (ch === '"' && cur.trim() === '') {
      quoted = true;
      cur = '';
    } else if (ch === delim) {
      out.push(cur);
      cur = '';
    } else cur += ch;
  }
  out.push(cur);
  return out.map((c) => c.trim());
}

/**
 * Tách 1 dòng dán vào: ưu tiên Tab (copy từ Excel), rồi `;`, rồi `,`. Không có dấu phân cách nào mà dạng
 * "2251220001 Nguyễn Văn An" (từ đầu có chữ số) → tách ở khoảng trắng đầu tiên.
 */
export function splitRosterLine(line: string): string[] {
  if (line.includes('\t')) return splitDelimited(line, '\t');
  if (line.includes(';')) return splitDelimited(line, ';');
  if (line.includes(',')) return splitDelimited(line, ',');
  const t = line.trim();
  const m = /^(\S+)\s+(.+)$/.exec(t);
  if (m && /\d/.test(m[1])) return [m[1], m[2].trim()];
  return [t];
}

// ---------------- Nhận dòng tiêu đề ----------------

/** Chữ thường, bỏ dấu tiếng Việt, gộp khoảng trắng: "Họ và Tên" → "ho va ten". */
export function normHeader(s: string): string {
  return s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

const HEADER_WORD = /\b(mssv|msv|msnv|ma|code|id|ho|ten|name|stt|tt|student|sinh vien|nhan vien)\b/;
const looksLikeCode = (s: string) => STUDENT_CODE_RE.test(s) && /\d/.test(s);

export function isHeaderRow(cells: string[]): boolean {
  const filled = cells.filter((c) => c.trim());
  if (!filled.length) return false;
  return filled.some((c) => HEADER_WORD.test(normHeader(c))) && !filled.some(looksLikeCode);
}

interface ColumnMap {
  code: number;
  /** 1 cột "Họ tên" hoặc 2 cột "Họ (đệm)" + "Tên". */
  name: number[];
}

/** Từ dòng tiêu đề → vị trí cột mã và họ tên; không nhận ra cột mã hoặc họ tên → null (dùng cách đoán theo dữ liệu). */
export function mapHeader(cells: string[]): ColumnMap | null {
  const h = cells.map(normHeader);
  const find = (re: RegExp) => h.findIndex((c) => re.test(c));
  // Cột mã cụ thể trước ("MSSV", "Mã sinh viên"), rồi mới tới tên chung ("Mã", "ID") – tránh nhầm cột "Mã lớp".
  let code = find(/^(mssv|msv|msnv|ma (so )?(sinh vien|sv|nhan vien|nv|hoc vien|hv|nguoi dung)|student ?(id|code|no))$/);
  if (code < 0) code = find(/^(ma|ma so|code|id|so hieu)$/);
  const full = find(/^(ho (va )?ten( day du)?( (sinh vien|nhan vien|hoc vien))?|full ?name|name|ten day du)$/);
  const ho = find(/^(ho|ho dem|ho lot|ho va ten dem|last ?name|surname)$/);
  const ten = find(/^(ten|first ?name|given ?name)$/);
  let name: number[] | null = null;
  if (full >= 0) name = [full];
  else if (ho >= 0 && ten >= 0) name = [ho, ten];
  else if (ten >= 0) name = [ten];
  if (code < 0 || !name) return null;
  return { code, name };
}

/** Không có tiêu đề: cột đầu là STT (số nhỏ) và cột sau giống mã → mã ở cột 2; còn lại mã ở cột 1, họ tên = cột kế tiếp. */
function guessRow(cells: string[]): { studentCode: string; fullName: string } {
  const c = cells.map((x) => x.trim());
  while (c.length && !c[c.length - 1]) c.pop();
  let i = 0;
  if (c.length >= 3 && /^\d{1,4}$/.test(c[0]) && looksLikeCode(c[1])) i = 1;
  // Bỏ ô trống giữa mã và họ tên (vd. cột ẩn trong Excel)
  let j = i + 1;
  while (j < c.length && !c[j]) j++;
  return { studentCode: c[i] ?? '', fullName: c[j] ?? '' };
}

export const normName = (s: string) => s.replace(/\s+/g, ' ').trim();
export const normCode = (s: string) => s.trim().toUpperCase();

/** Kiểm tra 1 dòng như Server; hợp lệ → null. */
export function studentRowError(studentCode: string, fullName: string): string | null {
  if (!studentCode) return 'Thiếu mã';
  if (!STUDENT_CODE_RE.test(studentCode)) return studentCode.length > 20 ? 'Mã dài quá 20 ký tự' : 'Mã chỉ gồm chữ, số, . _ -';
  if (!fullName) return 'Thiếu họ tên';
  if (fullName.length > FULL_NAME_MAX) return `Họ tên dài quá ${FULL_NAME_MAX} ký tự`;
  return null;
}

/** Bảng ô (dán / CSV / Excel) → dòng hợp lệ + dòng sai + dòng trùng. `firstLine` = số dòng của ô đầu tiên. */
export function parseRosterTable(table: string[][], firstLine = 1): RosterParse {
  const res: RosterParse = { rows: [], invalid: [], duplicates: [], headerLine: null };
  let map: ColumnMap | null = null;
  let seenData = false;
  const firstAt = new Map<string, number>();
  table.forEach((cells, idx) => {
    const line = idx + firstLine;
    if (!cells.some((c) => c && c.trim())) return;
    // Tiêu đề chỉ xét ở dòng có nội dung đầu tiên (dòng sau có chữ "Tên" là dữ liệu)
    if (!seenData && res.headerLine == null && isHeaderRow(cells)) {
      res.headerLine = line;
      map = mapHeader(cells);
      return;
    }
    seenData = true;
    const m = map as ColumnMap | null;
    const raw = m
      ? { studentCode: cells[m.code] ?? '', fullName: m.name.map((k) => cells[k] ?? '').join(' ') }
      : guessRow(cells);
    const studentCode = normCode(raw.studentCode);
    const fullName = normName(raw.fullName);
    const err = studentRowError(studentCode, fullName);
    if (err) {
      res.invalid.push({ line, studentCode, fullName, reason: err });
      return;
    }
    const prev = firstAt.get(studentCode);
    if (prev != null) {
      res.duplicates.push({ line, studentCode, fullName, reason: `Trùng mã với dòng ${prev}` });
      return;
    }
    firstAt.set(studentCode, line);
    res.rows.push({ line, studentCode, fullName });
  });
  return res;
}

/** Nội dung dán (nhiều dòng) → kết quả phân tích. */
export function parseRosterText(text: string): RosterParse {
  const lines = text.replace(/^﻿/, '').split(/\r\n|\n|\r/);
  return parseRosterTable(lines.map(splitRosterLine));
}

/** Gộp nhiều nguồn (dán + file): dòng trùng giữa các nguồn → giữ dòng đầu. */
export function mergeRosterParses(...parts: { label: string; parse: RosterParse }[]): RosterParse & { sourceOf: Map<ParsedStudent, string> } {
  const out: RosterParse & { sourceOf: Map<ParsedStudent, string> } = { rows: [], invalid: [], duplicates: [], headerLine: null, sourceOf: new Map() };
  const seen = new Map<string, string>();
  for (const { label, parse } of parts) {
    for (const r of parse.invalid) {
      out.sourceOf.set(r, label);
      out.invalid.push(r);
    }
    for (const r of parse.duplicates) {
      out.sourceOf.set(r, label);
      out.duplicates.push(r);
    }
    for (const r of parse.rows) {
      const where = seen.get(r.studentCode);
      if (where) {
        const d = { ...r, reason: `Trùng mã với ${where}` };
        out.sourceOf.set(d, label);
        out.duplicates.push(d);
        continue;
      }
      seen.set(r.studentCode, `${label} dòng ${r.line}`);
      out.sourceOf.set(r, label);
      out.rows.push(r);
    }
  }
  return out;
}

/** Ô của exceljs (chuỗi, số, ngày, rich text, công thức, liên kết) → chuỗi. */
export function cellText(v: unknown): string {
  if (v == null) return '';
  if (typeof v === 'string') return v;
  if (typeof v === 'number') return String(v);
  if (typeof v === 'boolean') return v ? 'TRUE' : 'FALSE';
  if (v instanceof Date) return v.toISOString().slice(0, 10);
  if (typeof v === 'object') {
    const o = v as { richText?: { text: string }[]; text?: unknown; result?: unknown };
    if (Array.isArray(o.richText)) return o.richText.map((r) => r.text).join('');
    if (o.text != null) return cellText(o.text);
    if ('result' in o) return cellText(o.result);
  }
  return String(v);
}

/** Byte của file .csv/.txt → chuỗi: UTF-8 (có/không BOM); không phải UTF-8 hợp lệ → Windows-1258 (Excel tiếng Việt cũ). */
export function decodeText(buf: ArrayBuffer): string {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(buf).replace(/^﻿/, '');
  } catch {
    try {
      return new TextDecoder('windows-1258').decode(buf);
    } catch {
      return new TextDecoder('utf-8').decode(buf);
    }
  }
}

/** Đọc file người dùng chọn (.csv/.txt/.xlsx) → kết quả phân tích. Chỉ dùng trong renderer (File API, exceljs nạp động). */
export async function parseRosterFile(file: File): Promise<RosterParse> {
  const buf = await file.arrayBuffer();
  if (/\.xlsx$/i.test(file.name)) {
    const mod = (await import('exceljs')) as unknown as { default?: typeof import('exceljs') } & typeof import('exceljs');
    const Excel = mod.default ?? mod;
    const wb = new Excel.Workbook();
    await wb.xlsx.load(buf);
    // Sheet đầu tiên có dữ liệu
    const ws = wb.worksheets.find((w) => w.actualRowCount > 0);
    if (!ws) return { rows: [], invalid: [], duplicates: [], headerLine: null };
    const table: string[][] = [];
    const cols = Math.max(ws.columnCount, 1);
    for (let r = 1; r <= ws.rowCount; r++) {
      const row = ws.getRow(r);
      const cells: string[] = [];
      for (let c = 1; c <= cols; c++) cells.push(cellText(row.getCell(c).value).trim());
      table.push(cells);
    }
    return parseRosterTable(table);
  }
  if (/\.xls$/i.test(file.name)) throw new Error('File .xls (Excel 97–2003) không được hỗ trợ – mở file và lưu lại dạng .xlsx hoặc .csv.');
  return parseRosterText(decodeText(buf));
}

/** Người hiện có sẽ bị xóa nếu chọn "Thay thế toàn bộ danh sách". */
export function removedByReplace(existing: { studentCode: string }[], incoming: { studentCode: string }[]): string[] {
  const keep = new Set(incoming.map((r) => normCode(r.studentCode)));
  return existing.map((s) => s.studentCode).filter((c) => !keep.has(normCode(c)));
}

// ---------------- Mã phòng / mã kích hoạt ----------------

/** "k7m2qx" / "K7M-2QX" / " K7M 2QX " → "K7M-2QX"; độ dài khác 6 → giữ nguyên (chữ hoa, bỏ ký tự lạ). */
export function formatRoomCode(code: string | null | undefined): string {
  if (!code) return '';
  const c = code.replace(/[^0-9A-Za-z]/g, '').toUpperCase();
  return c.length === 6 ? `${c.slice(0, 3)}-${c.slice(3)}` : c;
}

/** "abcdefgh" → "ABCD-EFGH" (mã kích hoạt lớp 8 ký tự); độ dài khác → giữ nguyên chữ hoa. */
export function formatActivationCode(code: string | null | undefined): string {
  if (!code) return '';
  const c = code.replace(/[^0-9A-Za-z]/g, '').toUpperCase();
  return c.length === 8 ? `${c.slice(0, 4)}-${c.slice(4)}` : c;
}

// ---------------- Người vào buổi / phòng chờ ----------------

export interface Tag {
  label: string;
  tone: Tone;
  title: string;
}

/** Huy hiệu của 1 người trong phòng chờ / danh sách đã vào. */
export function participantTags(p: Pick<Participant, 'verified' | 'inRoster'>): Tag[] {
  const tags: Tag[] = [];
  if (p.verified) tags.push({ label: 'Đã xác thực PIN', tone: 'ok', title: 'Đăng nhập bằng mã + PIN đã kích hoạt' });
  else tags.push({ label: 'Vào bằng mã phòng', tone: 'warn', title: 'Tự nhập mã và họ tên kèm mã phòng – chưa xác thực danh tính' });
  if (!p.inRoster) tags.push({ label: 'Ngoài danh sách', tone: 'info', title: 'Mã này không có trong danh sách lớp của buổi' });
  return tags;
}

const byTime = (a: string | null, b: string | null) => (a ?? '').localeCompare(b ?? '');

/** Tách danh sách theo trạng thái: chờ (cũ trước), đã vào (đang ở máy trước, rồi theo giờ vào), bị từ chối. */
export function splitParticipants(list: Participant[]) {
  const pending = list.filter((p) => p.status === 'PENDING').sort((a, b) => byTime(a.joinedAt, b.joinedAt));
  const admitted = list
    .filter((p) => p.status === 'ADMITTED')
    .sort((a, b) => Number(!!a.leftAt) - Number(!!b.leftAt) || byTime(a.admittedAt ?? a.joinedAt, b.admittedAt ?? b.joinedAt));
  const rejected = list.filter((p) => p.status === 'REJECTED').sort((a, b) => byTime(a.joinedAt, b.joinedAt));
  return { pending, admitted, rejected };
}

/** computerId → người đang ngồi máy đó (đã được cho vào, chưa rời). */
export function admittedByComputer(list: Participant[]): Record<number, Participant> {
  const m: Record<number, Participant> = {};
  for (const p of list) if (p.status === 'ADMITTED' && !p.leftAt && p.computerId != null) m[p.computerId] = p;
  return m;
}

/** Số người đang trong buổi / đang chờ: từ danh sách người vào nếu đã tải, ngược lại từ SessionDto. */
export function participantCounts(
  list: Participant[] | null,
  s: { participantCount?: number | null; pendingCount?: number | null } | null | undefined,
): { admitted: number; pending: number } {
  if (list) return { admitted: list.filter((p) => p.status === 'ADMITTED' && !p.leftAt).length, pending: list.filter((p) => p.status === 'PENDING').length };
  return { admitted: s?.participantCount ?? 0, pending: s?.pendingCount ?? 0 };
}

// ---------------- Báo cáo theo danh sách lớp ----------------

export const ROSTER_LABEL: Record<RosterStatus, string> = { PRESENT: 'Đúng giờ', LATE: 'Đi trễ', ABSENT: 'Vắng', PENDING: 'Chờ duyệt', REJECTED: 'Từ chối' };
export const ROSTER_TONE: Record<RosterStatus, Tone> = { PRESENT: 'ok', LATE: 'warn', ABSENT: 'muted', PENDING: 'accent', REJECTED: 'crit' };

export type RosterFilter = 'ALL' | 'ATTENDED' | 'LATE' | 'ABSENT' | 'GUEST' | 'PENDING' | 'REJECTED';

const attended = (r: RosterRow) => r.status === 'PRESENT' || r.status === 'LATE';

export function matchRosterFilter(r: RosterRow, f: RosterFilter): boolean {
  switch (f) {
    case 'ALL':
      return true;
    case 'ATTENDED':
      return r.inRoster && attended(r);
    case 'LATE':
      return r.inRoster && r.status === 'LATE';
    case 'ABSENT':
      return r.status === 'ABSENT';
    case 'GUEST':
      return !r.inRoster && attended(r);
    case 'PENDING':
      return r.status === 'PENDING';
    case 'REJECTED':
      return r.status === 'REJECTED';
  }
}

/** Tổng hợp theo đúng quy tắc docs/03 14.5 (dùng khi Server không gửi summary, và để đếm theo bộ lọc). */
export function summarizeRoster(rows: RosterRow[]): RosterReport['summary'] {
  const s = { total: 0, present: 0, late: 0, absent: 0, guests: 0, pending: 0, rejected: 0 };
  for (const r of rows) {
    if (r.inRoster) {
      s.total++;
      if (attended(r)) s.present++;
      if (r.status === 'LATE') s.late++;
      if (r.status === 'ABSENT') s.absent++;
    } else if (attended(r)) s.guests++;
    if (r.status === 'PENDING') s.pending++;
    if (r.status === 'REJECTED') s.rejected++;
  }
  return s;
}

export interface RosterChip {
  key: RosterFilter;
  label: string;
  value: number;
  /** Hiện "28/32" cho Có mặt. */
  display: string;
  tone: Tone;
}

/** Chip tổng hợp: Có mặt / Đi trễ / Vắng / Khách / Chờ duyệt / Từ chối. */
export function rosterChips(s: RosterReport['summary']): RosterChip[] {
  return [
    { key: 'ATTENDED', label: 'Có mặt', value: s.present, display: s.total ? `${s.present}/${s.total}` : String(s.present), tone: 'ok' },
    { key: 'LATE', label: 'Đi trễ', value: s.late, display: String(s.late), tone: 'warn' },
    { key: 'ABSENT', label: 'Vắng', value: s.absent, display: String(s.absent), tone: 'muted' },
    { key: 'GUEST', label: 'Khách', value: s.guests, display: String(s.guests), tone: 'info' },
    { key: 'PENDING', label: 'Chờ duyệt', value: s.pending, display: String(s.pending), tone: 'accent' },
    { key: 'REJECTED', label: 'Từ chối', value: s.rejected, display: String(s.rejected), tone: 'crit' },
  ];
}

/** Người trong danh sách lớp trước (theo mã), khách sau (theo mã). */
export function sortRosterRows(rows: RosterRow[]): RosterRow[] {
  return [...rows].sort((a, b) => Number(!a.inRoster) - Number(!b.inRoster) || a.studentCode.localeCompare(b.studentCode, 'vi', { numeric: true }));
}

export function filterRoster(rows: RosterRow[], f: RosterFilter, query = ''): RosterRow[] {
  const q = normHeader(query);
  return rows.filter(
    (r) => matchRosterFilter(r, f) && (!q || normHeader(r.studentCode).includes(q) || normHeader(r.fullName).includes(q) || normHeader(r.computerName ?? '').includes(q)),
  );
}

/** Cách xác thực hiển thị trong báo cáo. */
export const rosterAuth = (r: Pick<RosterRow, 'verified' | 'status'>) => (r.status === 'ABSENT' ? '' : r.verified ? 'PIN' : 'Mã phòng');
/** "Giờ vào": lúc được cho vào (người vào thẳng = lúc xin vào). */
export const rosterJoinTime = (r: Pick<RosterRow, 'admittedAt' | 'joinedAt'>) => r.admittedAt ?? r.joinedAt;

// ---------------- Hướng dẫn kích hoạt ----------------

/** Văn bản hướng dẫn đưa cho người dùng (sao chép / in). `t` = bộ từ hiển thị hiện hành. */
export function activationGuideText(cls: { name: string; activationCode: string }, t: { user: string; userCode: string; manager: string; session: string }): string {
  return [
    `Lớp: ${cls.name}`,
    `Mã kích hoạt: ${formatActivationCode(cls.activationCode)}`,
    '',
    'Kích hoạt lần đầu (chỉ làm một lần):',
    `1. Trên máy trạm, mở cửa sổ "Vào buổi" của LabMaster (tự hiện khi ${t.session} bắt đầu).`,
    `2. Chọn "Kích hoạt lần đầu", nhập ${t.userCode} và mã kích hoạt ở trên.`,
    '3. Tự đặt mã PIN gồm 4–6 chữ số và ghi nhớ. Không đưa PIN cho người khác.',
    '',
    `Các ${t.session} sau: chỉ cần nhập ${t.userCode} và PIN.`,
    `Quên PIN: nhờ ${t.manager} đặt lại PIN, sau đó kích hoạt lại bằng mã kích hoạt.`,
    `Không có tên trong danh sách: chọn "Vào bằng mã phòng", nhập mã phòng ${t.manager} cung cấp trong ${t.session} và chờ được cho vào.`,
  ].join('\n');
}
