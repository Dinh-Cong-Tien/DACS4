// v1.16 – Phân tích độ giống bài nộp Java (docs/03 Mục 20, docs/06 Mục 14).
// Nguyên tắc: giống nhau KHÔNG có nghĩa là chép bài – hệ thống chỉ xếp mức "cần xem" kèm lý do, giảng viên tự quyết định.
// Hàm thuần: nhãn / màu mức, nhóm & sắp cặp, bảng màu đoạn trùng, tô dòng – có test ở similarity.test.ts.
import type {
  SimilarityLevel,
  SimilarityMatch,
  SimilarityPair,
  SimilarityPerson,
  SimilarityReviewStatus,
  WorkspaceSimilarity,
} from '../api/types';
import type { Tone } from '../components/ui';

/** Câu nhắc nguyên tắc – hiển thị nguyên văn ở tab "Độ giống" và màn so sánh. */
export const SIMILARITY_PRINCIPLE =
  'Giống nhau không có nghĩa là chép bài – bài đơn giản thường có lời giải giống nhau. Hãy xem đoạn giống rồi tự quyết định.';

export const LEVEL_LABEL: Record<SimilarityLevel, string> = {
  HIGH: 'Nghi vấn cao – cần xem',
  REVIEW: 'Cần xem',
  LOW: 'Giống ở mức thường gặp',
  NONE: 'Không đáng kể',
};
/** Giải thích từng mức (không mang tính kết luận). */
export const LEVEL_HINT: Record<SimilarityLevel, string> = {
  HIGH: 'Giống bất thường so với mức chung của lớp và có nhiều đặc điểm hiếm trùng nhau. Nên mở so sánh để tự đánh giá.',
  REVIEW: 'Giống cao hơn mức chung của lớp hoặc có đặc điểm hiếm trùng nhau. Nên xem qua.',
  LOW: 'Giống ở mức thường gặp với đề này – thường do đề đơn giản hoặc cùng cách giải, thường không cần xem.',
  NONE: 'Không đáng kể.',
};
export const LEVEL_TONE: Record<SimilarityLevel, Tone> = { HIGH: 'crit', REVIEW: 'warn', LOW: 'muted', NONE: 'muted' };
export const LEVEL_ORDER: SimilarityLevel[] = ['HIGH', 'REVIEW', 'LOW'];

export const SIM_REVIEW_LABEL: Record<SimilarityReviewStatus, string> = {
  PENDING: 'Chưa xem xét',
  NOT_COPIED: 'Không chép (giống do đề)',
  SUSPECTED: 'Nghi chép',
};
export const SIM_REVIEW_TONE: Record<SimilarityReviewStatus, Tone> = { PENDING: 'muted', NOT_COPIED: 'ok', SUSPECTED: 'warn' };
export const SIM_NOTE_MAX = 500;

export const SIM_STATUS_LABEL: Record<WorkspaceSimilarity['status'], string> = {
  NONE: 'Chưa phân tích',
  RUNNING: 'Đang phân tích...',
  DONE: 'Đã phân tích',
  ERROR: 'Phân tích lỗi',
};

/** 0.923 → "92%"; null → "—". */
export function fmtPct(v: number | null | undefined): string {
  if (v == null || !Number.isFinite(v)) return '—';
  return `${Math.round(v * 100)}%`;
}
/** "Mức giống chung của lớp: trung vị 41% · 90% số cặp dưới 63%". */
export function baselineText(b: WorkspaceSimilarity['baseline'] | null | undefined): string {
  if (!b) return 'Chưa có mức giống chung của lớp.';
  return `Mức giống chung của lớp: trung vị ${fmtPct(b.median)} · 90% số cặp dưới ${fmtPct(b.p90)}`;
}

export const pairKey = (a: number, b: number) => (a < b ? `${a}-${b}` : `${b}-${a}`);
export const pairKeyOf = (p: Pick<SimilarityPair, 'a' | 'b'>) => pairKey(p.a.computerId, p.b.computerId);

/** "Nguyễn Văn A (22IT001)" / tên máy khi chưa rõ người làm. */
export function personName(p: SimilarityPerson): string {
  if (p.studentName && p.studentCode && p.studentCode !== 'UNKNOWN') return `${p.studentName} (${p.studentCode})`;
  return p.studentName || p.computerName;
}

const LEVEL_RANK: Record<SimilarityLevel, number> = { HIGH: 0, REVIEW: 1, LOW: 2, NONE: 3 };
/** Mức (HIGH → REVIEW → LOW) rồi độ giống cấu trúc giảm dần, rồi tên máy. */
export function sortPairs(pairs: readonly SimilarityPair[]): SimilarityPair[] {
  return [...pairs].sort(
    (x, y) =>
      LEVEL_RANK[x.level] - LEVEL_RANK[y.level] ||
      y.structural - x.structural ||
      y.verbatim - x.verbatim ||
      x.a.computerName.localeCompare(y.a.computerName, 'vi', { numeric: true }),
  );
}

export interface PairGroup {
  level: SimilarityLevel;
  label: string;
  hint: string;
  tone: Tone;
  pairs: SimilarityPair[];
}
/** Nhóm theo mức (bỏ NONE, bỏ nhóm rỗng), trong nhóm sắp theo độ giống cấu trúc giảm dần. */
export function groupPairs(pairs: readonly SimilarityPair[], opts: { pendingOnly?: boolean } = {}): PairGroup[] {
  const list = sortPairs(pairs.filter((p) => p.level !== 'NONE' && (!opts.pendingOnly || p.reviewStatus === 'PENDING')));
  return LEVEL_ORDER.map((level) => ({
    level,
    label: LEVEL_LABEL[level],
    hint: LEVEL_HINT[level],
    tone: LEVEL_TONE[level],
    pairs: list.filter((p) => p.level === level),
  })).filter((g) => g.pairs.length > 0);
}
export function countByLevel(pairs: readonly SimilarityPair[]): Record<SimilarityLevel, number> {
  const c: Record<SimilarityLevel, number> = { HIGH: 0, REVIEW: 0, LOW: 0, NONE: 0 };
  for (const p of pairs) c[p.level] = (c[p.level] ?? 0) + 1;
  return c;
}
/** Thay cặp đã xem xét (theo cặp máy, a/b bất kỳ) – giữ nguyên thứ tự. */
export function upsertPair(pairs: readonly SimilarityPair[], p: SimilarityPair): SimilarityPair[] {
  const k = pairKeyOf(p);
  return pairs.map((x) => (pairKeyOf(x) === k ? { ...x, ...p } : x));
}

// ---------------- Màn so sánh: bảng màu + tô dòng ----------------
/** Bảng màu đoạn trùng (mỗi đoạn 1 màu, xoay vòng); `fill` nền dòng, `edge` vạch trái / ô chú thích. */
export const MATCH_PALETTE: readonly { edge: string; fill: string }[] = [
  { edge: '#3b82f6', fill: 'rgba(59,130,246,0.16)' },
  { edge: '#f59e0b', fill: 'rgba(245,158,11,0.18)' },
  { edge: '#10b981', fill: 'rgba(16,185,129,0.16)' },
  { edge: '#ec4899', fill: 'rgba(236,72,153,0.16)' },
  { edge: '#8b5cf6', fill: 'rgba(139,92,246,0.17)' },
  { edge: '#06b6d4', fill: 'rgba(6,182,212,0.17)' },
  { edge: '#ef4444', fill: 'rgba(239,68,68,0.15)' },
  { edge: '#84cc16', fill: 'rgba(132,204,22,0.18)' },
];
export const matchColor = (i: number) => MATCH_PALETTE[((i % MATCH_PALETTE.length) + MATCH_PALETTE.length) % MATCH_PALETTE.length];

export type Side = 'A' | 'B';
const fileOf = (m: SimilarityMatch, side: Side) => (side === 'A' ? m.fileA : m.fileB);
const rangeOf = (m: SimilarityMatch, side: Side) => (side === 'A' ? m.linesA : m.linesB);

/**
 * Tô dòng của 1 file 1 bên: phần tử i (dòng i+1) = chỉ số đoạn trùng (trong `matches`) phủ dòng đó, hoặc null.
 * Nhiều đoạn chồng nhau → giữ đoạn đầu tiên. Dòng ngoài [1, lineCount] bị bỏ.
 */
export function lineDecorations(lineCount: number, matches: readonly SimilarityMatch[], side: Side, file: string): (number | null)[] {
  const out: (number | null)[] = new Array(Math.max(0, lineCount)).fill(null);
  matches.forEach((m, idx) => {
    if (fileOf(m, side) !== file) return;
    const [s, e] = rangeOf(m, side);
    const from = Math.max(1, Math.min(s, e));
    const to = Math.min(lineCount, Math.max(s, e));
    for (let l = from; l <= to; l++) if (out[l - 1] == null) out[l - 1] = idx;
  });
  return out;
}
/** Đoạn trùng tương ứng ở bên kia (file + dòng đầu) để cuộn tới. */
export function counterpart(matches: readonly SimilarityMatch[], idx: number, from: Side): { side: Side; file: string; line: number } | null {
  const m = matches[idx];
  if (!m) return null;
  const to: Side = from === 'A' ? 'B' : 'A';
  return { side: to, file: fileOf(m, to), line: Math.min(...rangeOf(m, to)) };
}
/** Số đoạn trùng theo từng file của 1 bên (để chọn file mặc định / hiện bên cạnh tên file). */
export function matchCountByFile(matches: readonly SimilarityMatch[], side: Side): Record<string, number> {
  const c: Record<string, number> = {};
  for (const m of matches) c[fileOf(m, side)] = (c[fileOf(m, side)] ?? 0) + 1;
  return c;
}
/** File mặc định: file có nhiều đoạn trùng nhất, không có → file đầu tiên. */
export function defaultFile(files: readonly { path: string }[], matches: readonly SimilarityMatch[], side: Side): string | null {
  if (!files.length) return null;
  const c = matchCountByFile(matches, side);
  let best = files[0].path;
  for (const f of files) if ((c[f.path] ?? 0) > (c[best] ?? 0)) best = f.path;
  return best;
}
/** Tách nội dung file thành dòng (chuẩn hóa \r\n). */
export const codeLines = (content: string | null | undefined) => (content ?? '').replace(/\r\n?/g, '\n').split('\n');
