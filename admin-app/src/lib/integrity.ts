// v1.15 – Chống gian lận: điểm rủi ro + bằng chứng + xem xét (docs/03 Mục 19, docs/06 Mục 13).
// Hàm thuần (nhãn, màu, định dạng, lọc, dòng Excel) – có test ở integrity.test.ts.
import type {
  AlertEvent,
  EvidenceItem,
  IntegrityDetail,
  IntegrityEvent,
  IntegrityStudent,
  IntegrityVerdict,
  ReviewStatus,
  RiskLevel,
  ViolationSeverity,
  ViolationType,
} from '../api/types';
import type { Tone } from '../components/ui';
import { cap, getTerms } from '../store/termsStore';
import { VIOLATION_LABEL } from './format';
import { excelDate, type CellValue, type SheetSpec } from './reportXlsx';

export const RISK_LEVEL_LABEL: Record<RiskLevel, string> = {
  NONE: 'Không có dấu hiệu',
  LOW: 'Thấp',
  MEDIUM: 'Trung bình',
  HIGH: 'Cao',
};

/** Tông dùng chung (Badge / StatCard). MEDIUM không có tông cam riêng → dùng lớp `RISK_CLASS` cho màu cam. */
export const RISK_TONE: Record<RiskLevel, Tone> = { NONE: 'muted', LOW: 'warn', MEDIUM: 'warn', HIGH: 'crit' };

/** Lớp màu theo mức: HIGH đỏ, MEDIUM cam, LOW vàng, NONE xám. */
export const RISK_CLASS: Record<RiskLevel, { soft: string; bar: string; text: string }> = {
  HIGH: { soft: 'border-crit/40 bg-crit/[0.12] text-crit', bar: 'bg-crit', text: 'text-crit' },
  MEDIUM: { soft: 'border-orange-500/40 bg-orange-500/[0.14] text-orange-500', bar: 'bg-orange-500', text: 'text-orange-500' },
  LOW: { soft: 'border-warn/40 bg-warn/[0.12] text-warn', bar: 'bg-warn', text: 'text-warn' },
  NONE: { soft: 'border-line bg-surface3 text-muted', bar: 'bg-muted/40', text: 'text-muted' },
};

/** Mức theo điểm (docs/03 Mục 19 – dự phòng khi Server không gửi `riskLevel`). */
export function riskLevelOf(score: number | null | undefined): RiskLevel {
  if (score == null || !(score > 0)) return 'NONE';
  if (score >= 60) return 'HIGH';
  if (score >= 30) return 'MEDIUM';
  return 'LOW';
}

export const VERDICT_LABEL: Record<IntegrityVerdict, string> = {
  CLEAN: 'Không vi phạm',
  WARNING: 'Cảnh cáo',
  CHEATING: 'Gian lận',
};
export const VERDICT_TONE: Record<IntegrityVerdict, Tone> = { CLEAN: 'ok', WARNING: 'warn', CHEATING: 'crit' };

export const REVIEW_LABEL: Record<ReviewStatus, string> = {
  PENDING: 'Chưa xem xét',
  CONFIRMED: 'Đã xác nhận',
  DISMISSED: 'Đã bỏ qua (báo nhầm)',
};

export const SEVERITY_LABEL: Record<ViolationSeverity, string> = {
  WARN: 'Tính điểm',
  INFO: 'Không tính điểm',
};

/** Trọng số mặc định (khi Server không gửi `weights`). */
export const DEFAULT_WEIGHTS: Record<ViolationType, number> = {
  VM_DETECTED: 40,
  MULTI_MONITOR: 25,
  USB_DEVICE: 25,
  TOOL_BLOCKED: 20,
  AGENT_DISCONNECTED: 10,
  FOCUS_LOST: 10,
};

/** Thứ tự hiển thị các loại (nặng → nhẹ). */
export const VIOLATION_ORDER: ViolationType[] = ['VM_DETECTED', 'MULTI_MONITOR', 'USB_DEVICE', 'TOOL_BLOCKED', 'AGENT_DISCONNECTED', 'FOCUS_LOST'];

/** Ghi chú cách tính điểm (tiếng Việt) cho ngăn chi tiết. */
export function scoringNote(weights?: Partial<Record<ViolationType, number>> | null): string {
  const w = { ...DEFAULT_WEIGHTS, ...(weights ?? {}) };
  const parts = VIOLATION_ORDER.map((t) => `${VIOLATION_LABEL[t]} ${w[t]}`).join(', ');
  return (
    `Mỗi loại vi phạm có trọng số (${parts}). Lần thứ nhất tính đủ trọng số, lần thứ hai cộng thêm 50 %, ` +
    'từ lần thứ ba trở đi tối đa gấp đôi trọng số. Tổng tối đa 100 điểm. Chỉ tính vi phạm chưa bị bỏ qua; ' +
    'các ghi nhận "Không tính điểm" (vd. quét chương trình lúc phát đề) không được cộng. ' +
    'Mức: 1–29 Thấp, 30–59 Trung bình, từ 60 Cao.'
  );
}

/** "Phút mm:ss" tính từ lúc bắt đầu ca (phút có thể ≥ 60). null → "—". */
export function fmtOffset(seconds: number | null | undefined): string {
  if (seconds == null || !Number.isFinite(seconds)) return '—';
  const s = Math.max(0, Math.floor(seconds));
  const m = Math.floor(s / 60);
  return `Phút ${String(m).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
}

/** Vi phạm INFO (chỉ ghi nhận) → không hú còi / không popup. Thiếu `severity` = WARN. */
export const isSilentAlert = (a: Pick<AlertEvent, 'severity'>) => a.severity === 'INFO';

export interface IntegrityFilter {
  level: RiskLevel | 'ALL';
  pendingOnly: boolean;
  /** Tìm theo máy / mã / tên (không phân biệt hoa thường, bỏ dấu). */
  q?: string;
}

const fold = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .toLowerCase();

/** Sắp xếp: điểm rủi ro giảm dần rồi tên máy (số tự nhiên). */
export function sortStudents<T extends Pick<IntegrityStudent, 'riskScore' | 'computerName'>>(list: readonly T[]): T[] {
  return [...list].sort((a, b) => b.riskScore - a.riskScore || a.computerName.localeCompare(b.computerName, 'vi', { numeric: true }));
}

export function filterStudents(list: readonly IntegrityStudent[], f: IntegrityFilter): IntegrityStudent[] {
  const q = f.q?.trim() ? fold(f.q.trim()) : '';
  return sortStudents(
    list.filter(
      (s) =>
        (f.level === 'ALL' || s.riskLevel === f.level) &&
        (!f.pendingOnly || s.pendingCount > 0) &&
        (!q || fold(`${s.computerName} ${s.studentCode ?? ''} ${s.studentName ?? ''}`).includes(q)),
    ),
  );
}

/** Thay 1 người (phản hồi 19.4 / 19.5) vào danh sách; giữ thứ tự theo điểm. */
export function upsertStudent(list: readonly IntegrityStudent[], s: IntegrityStudent): IntegrityStudent[] {
  const i = list.findIndex((x) => x.computerId === s.computerId);
  const next = i >= 0 ? list.map((x, k) => (k === i ? { ...x, ...s } : x)) : [...list, s];
  return sortStudents(next);
}

/** Chip loại vi phạm × số lần (theo thứ tự nặng → nhẹ). */
export function countChips(counts: Partial<Record<ViolationType, number>> | null | undefined): { type: ViolationType; count: number }[] {
  if (!counts) return [];
  const known = VIOLATION_ORDER.filter((t) => (counts[t] ?? 0) > 0).map((t) => ({ type: t, count: counts[t]! }));
  const other = (Object.keys(counts) as ViolationType[]).filter((t) => !VIOLATION_ORDER.includes(t) && (counts[t] ?? 0) > 0).map((t) => ({ type: t, count: counts[t]! }));
  return [...known, ...other];
}

/** Ảnh bằng chứng của 1 người theo thứ tự thời gian (vi phạm + chụp theo yêu cầu) – dùng cho trước/sau trong trình xem ảnh. */
export interface EvidenceView extends EvidenceItem {
  /** Loại vi phạm của ảnh (null = chụp theo yêu cầu). */
  type: ViolationType | null;
  offsetSeconds: number | null;
}
export function evidenceList(d: Pick<IntegrityDetail, 'events' | 'manualEvidence'>, startedAt?: string | null): EvidenceView[] {
  const start = startedAt ? new Date(startedAt).getTime() : NaN;
  const out: EvidenceView[] = [];
  for (const e of d.events) for (const x of e.evidence ?? []) out.push({ ...x, type: e.type, offsetSeconds: e.offsetSeconds });
  for (const x of d.manualEvidence ?? []) {
    const t = x.capturedAt ? new Date(x.capturedAt).getTime() : NaN;
    out.push({ ...x, type: null, offsetSeconds: Number.isFinite(start) && Number.isFinite(t) ? Math.max(0, Math.round((t - start) / 1000)) : null });
  }
  return out.sort((a, b) => (a.capturedAt ?? '').localeCompare(b.capturedAt ?? '') || a.id - b.id);
}

export const INTEGRITY_SHEET_NAME = 'Gian lận';

const personOf = (s: Pick<IntegrityStudent, 'studentCode' | 'studentName'>) =>
  s.studentName ? `${s.studentName}${s.studentCode ? ` (${s.studentCode})` : ''}` : s.studentCode ?? 'Chưa nộp bài';

/** Sheet Excel "Gian lận": mỗi vi phạm 1 dòng (máy, người, thời điểm, phút thứ, loại, mức, chi tiết, trạng thái xem xét, có ảnh). */
export function buildIntegritySheet(details: readonly IntegrityDetail[]): SheetSpec {
  const tUser = cap(getTerms().user);
  const rows: CellValue[][] = [];
  const sorted = [...details].sort((a, b) => a.computerName.localeCompare(b.computerName, 'vi', { numeric: true }));
  for (const d of sorted) {
    const events = [...d.events].sort((a, b) => a.detectedAt.localeCompare(b.detectedAt));
    for (const e of events) rows.push(integrityRow(d, e));
  }
  return {
    name: INTEGRITY_SHEET_NAME,
    headers: ['STT', 'Máy', tUser, 'Thời điểm', 'Phút thứ', 'Loại vi phạm', 'Mức', 'Chi tiết', 'Trạng thái xem xét', 'Có ảnh'],
    widths: [6, 16, 30, 18, 12, 24, 16, 48, 22, 8],
    dateCols: [3],
    rows: rows.map((r, i) => [i + 1, ...r]),
  };
}

function integrityRow(d: IntegrityDetail, e: IntegrityEvent): CellValue[] {
  return [
    d.computerName,
    personOf(d),
    excelDate(e.detectedAt),
    e.offsetSeconds == null ? '' : fmtOffset(e.offsetSeconds).replace('Phút ', ''),
    VIOLATION_LABEL[e.type] ?? e.type,
    SEVERITY_LABEL[e.severity] ?? e.severity,
    e.details ?? '',
    REVIEW_LABEL[e.reviewStatus] ?? e.reviewStatus,
    e.evidence?.length ? 'Có' : 'Không',
  ];
}

/** Điểm sau xử lý: CHEATING + hủy điểm → 0; còn lại = điểm bài (ưu tiên `finalScore` của Server). */
export function finalScoreOf(s: { score: number | null; finalScore?: number | null; verdict?: IntegrityVerdict | null; voidScore?: boolean }): number | null {
  if (s.finalScore != null) return s.finalScore;
  if (s.verdict === 'CHEATING' && s.voidScore) return 0;
  return s.score;
}

/** Chạy `fn` cho từng phần tử với tối đa `limit` lời gọi song song; lỗi từng phần tử → null. */
export async function mapLimit<T, R>(items: readonly T[], limit: number, fn: (x: T) => Promise<R>): Promise<(R | null)[]> {
  const out: (R | null)[] = new Array(items.length).fill(null);
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const i = next++;
      try {
        out[i] = await fn(items[i]);
      } catch {
        out[i] = null;
      }
    }
  };
  await Promise.all(Array.from({ length: Math.max(1, Math.min(limit, items.length)) }, worker));
  return out;
}

/** Mô tả kết quả chụp màn hình (19.6) cho toast. */
export function captureSummary(r: { dispatched: number[]; skippedOffline: number[]; skippedRateLimited: number[] }): { kind: 'success' | 'warning'; title: string; body?: string } {
  const parts: string[] = [];
  if (r.skippedOffline.length) parts.push(`${r.skippedOffline.length} máy ngoại tuyến`);
  if (r.skippedRateLimited.length) parts.push(`${r.skippedRateLimited.length} máy vừa được chụp (chờ 10 giây)`);
  if (!r.dispatched.length) return { kind: 'warning', title: 'Không gửi được yêu cầu chụp', body: parts.length ? `Bỏ qua: ${parts.join(', ')}.` : 'Không có máy nào đang làm bài.' };
  return {
    kind: parts.length ? 'warning' : 'success',
    title: `Đã gửi yêu cầu chụp màn hình tới ${r.dispatched.length} máy`,
    body: parts.length ? `Bỏ qua: ${parts.join(', ')}.` : 'Ảnh sẽ hiện trong vài giây.',
  };
}

/** Chi tiết vi phạm để hiển thị: Agent cũ (< v1.15) gửi FOCUS_LOST bằng tiếng Anh → đổi sang tiếng Việt. */
export function violationDetailText(details: string | null | undefined): string {
  if (!details) return '';
  if (details === 'Foreground window changed') return 'Chuyển sang cửa sổ khác ngoài bài thi';
  return details;
}
