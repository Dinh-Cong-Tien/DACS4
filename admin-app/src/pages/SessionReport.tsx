// Báo cáo buổi học (v1.6 F4, `/sessions/:id`): tổng quan, điểm danh (lọc Có mặt/Trễ/Vắng), cảnh báo, vi phạm thi,
// ứng dụng bị chặn, lệnh giáo viên. Xuất Excel (.xlsx thật – exceljs) và PDF (Electron printToPDF qua IPC `report:pdf`;
// trình duyệt → window.print()). Bản in A4 là 1 cây DOM riêng render qua portal `.print-root` (index.css @media print).
import {
  AlertTriangle,
  AppWindow,
  ArrowLeft,
  Ban,
  BellRing,
  CalendarCheck,
  Clock,
  FileDown,
  FileSpreadsheet,
  MessagesSquare,
  RefreshCw,
  Search,
  ShieldAlert,
  Terminal,
  UserCheck,
  UserX,
  Users,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { api } from '../api/endpoints';
import { apiError } from '../api/http';
import { realtime } from '../api/realtime';
import type { AppUsage, AttendanceRow, AttendanceStatus, RoomMessage, RosterReport, SessionReport as Report } from '../api/types';
import { AppUsagePanel } from '../components/AppUsagePanel';
import { OversightCallout, useOversight } from '../components/Oversight';
import { listPathFor } from '../lib/training';
import { friendlyAppName } from '../lib/appNames';
import { fmtUsage, topAppsLine } from '../lib/appUsage';
import { LEVEL_LABEL, fmtAvgWait, groupRoomMessages } from '../lib/conversation';
import { Badge, Button, Callout, Card, Empty, ErrorState, Loading, Page, PageHeader, Segmented, StatCard, TONE_BG, Tabs, cx, toast } from '../components/ui';
import { ATTENDANCE_TONE, filterAttendance, fmtMinutes, sortAttendance, summarizeAttendance, type AttendanceFilter } from '../lib/attendance';
import { AUDIT_ACTION_LABEL, METRIC_LABEL, VIOLATION_LABEL, fmtDateTime, fmtTime } from '../lib/format';
import { fmtAuditDetails } from '../lib/auditDetails';
import { downloadReportXlsx, reportFileName } from '../lib/reportXlsx';
import { ROSTER_LABEL, ROSTER_TONE, filterRoster, rosterAuth, rosterChips, rosterJoinTime, sortRosterRows, type RosterFilter } from '../lib/roster';
import { useComputers, useRoomNameOf } from '../store/computerStore';
import { useRoomExtras } from '../store/roomExtrasStore';
import { useTerms } from '../store/termsStore';

type Tab = 'alerts' | 'violations' | 'appBlocks' | 'commands' | 'conversation' | 'apps';
const label = (m: Record<string, string>, k: string | null | undefined) => (k ? m[k] ?? k : '—');

/**
 * Nhãn trạng thái từng dòng điểm danh trên báo cáo. "Có mặt" (tổng) = Đúng giờ + Đi trễ – khớp thẻ "Có mặt",
 * banner buổi học và docs/03 (`summary.present` gồm cả trễ), tránh 2 con số "Có mặt" khác nhau trên cùng trang.
 */
const STATUS_LABEL: Record<AttendanceStatus, string> = { PRESENT: 'Đúng giờ', LATE: 'Đi trễ', ABSENT: 'Vắng', EXCUSED: 'Vắng có phép' };
const pctOf = (n: number, total: number) => (total > 0 ? Math.round((n / total) * 100) : 0);
/** "Thực hiện bởi" gọn: 1 người → tên; 2 người khác nhau → "a (bắt đầu), b (kết thúc)". */
const byWhom = (start?: string | null, end?: string | null) =>
  !start && !end ? '—' : !end || end === start ? start ?? end ?? '—' : `${start ?? '—'} (bắt đầu), ${end} (kết thúc)`;

function Back() {
  const tm = useTerms();
  const admin = useOversight();
  return (
    <Link to={listPathFor('sessions', admin)} className="inline-flex items-center gap-1.5 text-xs font-medium text-muted transition hover:text-accent">
      <ArrowLeft className="h-3.5 w-3.5" /> Danh sách {tm.session}
    </Link>
  );
}

function SimpleTable({ head, rows, empty }: { head: string[]; rows: React.ReactNode[][]; empty: string }) {
  const tm = useTerms();
  if (!rows.length)
    return (
      <Empty compact title={empty}>
        Không ghi nhận sự kiện nào trong thời gian diễn ra {tm.session}.
      </Empty>
    );
  return (
    <div className="overflow-x-auto">
      <table className="table-base min-w-[720px]">
        <thead>
          <tr>
            {head.map((h) => (
              <th key={h}>{h}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={i}>
              {r.map((c, j) => (
                <td key={j} className={cx(j === 0 && 'num whitespace-nowrap')}>
                  {c}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** Bản in A4 (nền trắng, chữ đen) – chỉ hiện khi in / printToPDF. Kiểu dáng: index.css (@media print, .print-root). */
function PrintView({ r }: { r: Report }) {
  const tm = useTerms();
  const s = r.session;
  const sum = r.summary;
  const rows = sortAttendance(r.attendance);
  const printedAt = new Date();
  const ongoing = !s.endedAt;
  const ROMAN = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII'];
  const roster = r.roster ?? null;
  let no = 0;
  const right = { textAlign: 'right' } as const;
  /** widths: độ rộng cột (%), bỏ trống = tự co giãn. */
  const section = (title: string, head: string[], body: (string | number)[][], widths: (string | undefined)[] = [], emptyText = 'Không ghi nhận.') => (
    <section className="pr-section">
      <h2>
        {ROMAN[no++]}. {title}
        {body.length ? ` (${body.length})` : ''}
      </h2>
      {body.length ? (
        <table>
          <thead>
            <tr>
              {head.map((h, j) => (
                <th key={h} style={{ width: widths[j] }}>
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {body.map((b, i) => (
              <tr key={i}>
                {b.map((c, j) => (
                  <td key={j} style={typeof c === 'number' ? right : undefined}>
                    {c === '' ? '—' : c}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      ) : (
        <p className="pr-muted">{emptyText}</p>
      )}
    </section>
  );
  const stat = (k: string, v: string | number) => (
    <td style={{ textAlign: 'center', width: '16.66%' }}>
      <div style={{ fontSize: '8.5pt', color: '#555' }}>{k}</div>
      <div style={{ fontSize: '13pt', fontWeight: 700 }}>{v}</div>
    </td>
  );
  return createPortal(
    <div className="print-root" aria-hidden>
      <header className="pr-head">
        <div>
          <div className="pr-school">TRƯỜNG ĐẠI HỌC CÔNG NGHỆ THÔNG TIN VÀ TRUYỀN THÔNG VIỆT – HÀN</div>
          <div className="pr-sub">Hệ thống quản lý phòng máy Hybrid LabMaster</div>
        </div>
        <div className="pr-right">
          Mã báo cáo: BH-{s.id}
          <br />
          In lúc {fmtDateTime(printedAt.toISOString())}
        </div>
      </header>
      <h1>BÁO CÁO {tm.session.toUpperCase()}</h1>
      {ongoing && (
        <p className="pr-muted" style={{ textAlign: 'center', marginTop: -4 }}>
          ({tm.Session} chưa kết thúc – số liệu tính đến thời điểm in)
        </p>
      )}
      <table className="pr-info">
        <tbody>
          <tr>
            <th>{tm.Session}</th>
            <td>{s.title}</td>
            <th>Phòng máy</th>
            <td>{s.roomName ?? `#${s.roomId}`}</td>
          </tr>
          <tr>
            <th>Bắt đầu</th>
            <td>{fmtDateTime(s.startedAt)}</td>
            <th>Kết thúc</th>
            <td>{s.endedAt ? fmtDateTime(s.endedAt) : 'Đang diễn ra'}</td>
          </tr>
          <tr>
            <th>Thời lượng</th>
            <td>{fmtMinutes(s.durationMinutes)}</td>
            <th>{tm.Manager}</th>
            <td>{byWhom(s.startedByUsername, s.endedByUsername)}</td>
          </tr>
        </tbody>
      </table>
      <table className="pr-stats" style={{ marginTop: 8 }}>
        <tbody>
          <tr>
            {stat('Tổng số máy', sum.totalComputers)}
            {stat('Có mặt', `${sum.present} (${pctOf(sum.present, sum.totalComputers)}%)`)}
            {stat('Đúng giờ', Math.max(0, sum.present - sum.late))}
            {stat('Đi trễ', sum.late)}
            {stat('Vắng', sum.absent)}
            {stat('Vắng có phép', sum.excused ?? 0)}
            {stat('Sự kiện', sum.alerts + sum.violations + sum.appBlocks)}
          </tr>
        </tbody>
      </table>
      {section(
        'Điểm danh',
        ['STT', 'Máy', 'Chỗ', 'Tài khoản Windows', 'Trạng thái', 'Vào lần đầu', 'Lần cuối', 'Thời gian trực tuyến'],
        rows.map((a, i) => [i + 1, a.computerName, a.seat ?? '', a.windowsUser ?? '', STATUS_LABEL[a.status] + (a.overridden ? (a.note ? ` (${a.note})` : ' (sửa tay)') : ''), fmtTime(a.firstSeen), fmtTime(a.lastSeen), a.status === 'ABSENT' || a.status === 'EXCUSED' ? '' : fmtMinutes(a.onlineMinutes)]),
        ['6%', '15%', '7%', '18%', '11%', '12%', '12%', '19%'],
        'Không có dữ liệu điểm danh.',
      )}
      {roster && (
        <>
          {section(
            `Điểm danh theo danh sách lớp${s.className ? ` – ${s.className}` : ''}`,
            ['STT', tm.UserCode, 'Họ tên', 'Trạng thái', 'Máy', 'Giờ vào', 'Giờ rời', 'Xác thực'],
            sortRosterRows(roster.rows).map((x, i) => [
              i + 1,
              x.studentCode,
              x.fullName,
              ROSTER_LABEL[x.status] + (x.inRoster ? '' : ' (khách)'),
              x.computerName ?? '',
              rosterJoinTime(x) ? fmtTime(rosterJoinTime(x)) : '',
              x.leftAt ? fmtTime(x.leftAt) : '',
              rosterAuth(x),
            ]),
            ['6%', '15%', '25%', '13%', '13%', '10%', '10%', '8%'],
            `Không có ${tm.user} nào trong danh sách lớp.`,
          )}
          <p className="pr-muted" style={{ marginTop: 4 }}>
            {rosterChips(roster.summary)
              .map((c) => `${c.label}: ${c.display}`)
              .join(' · ')}
          </p>
        </>
      )}
      {section(
        'Cảnh báo tài nguyên',
        ['Thời điểm', 'Máy', 'Chỉ số', 'Giá trị', 'Trạng thái'],
        r.alerts.map((a) => [fmtTime(a.time), a.computerName, label(METRIC_LABEL, a.metric), a.value == null ? '' : `${Math.round(a.value)}%`, a.status === 'OPEN' ? 'Đang vượt ngưỡng' : 'Đã bình thường']),
        ['14%', '20%', '16%', '14%'],
        'Không có máy nào vượt ngưỡng tài nguyên.',
      )}
      {section(
        'Vi phạm thi',
        ['Thời điểm', 'Máy', tm.Exam, 'Loại vi phạm', 'Chi tiết'],
        r.violations.map((v) => [fmtTime(v.time), v.computerName, v.examTitle ?? '', label(VIOLATION_LABEL, v.type), v.detail ?? '']),
        ['14%', '16%', '24%', '18%'],
        'Không có vi phạm.',
      )}
      {section(
        'Ứng dụng bị chặn',
        ['Thời điểm', 'Máy', 'Ứng dụng', 'Tiêu đề cửa sổ', 'Kết quả'],
        r.appBlocks.map((b) => [fmtTime(b.time), b.computerName, b.processName, b.windowTitle ?? '', b.action === 'KILLED' ? 'Đã tắt' : 'Không tắt được']),
        ['14%', '16%', '18%', undefined, '15%'],
        'Không có ứng dụng nào bị chặn.',
      )}
      {section(
        `Lệnh ${tm.manager}`,
        ['Thời điểm', 'Người thực hiện', 'Lệnh', 'Đối tượng', 'Chi tiết'],
        r.commands.map((c) => [fmtTime(c.time), c.username ?? '', label(AUDIT_ACTION_LABEL, c.action), c.target ?? '', fmtAuditDetails(c.action, c.details) ?? '']),
        ['14%', '16%', '22%', '18%'],
        'Không có lệnh nào.',
      )}
      <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: 24, breakInside: 'avoid' }}>
        <div style={{ textAlign: 'center', minWidth: '45%' }}>
          <div style={{ fontStyle: 'italic' }}>
            Ngày {String(printedAt.getDate()).padStart(2, '0')} tháng {String(printedAt.getMonth() + 1).padStart(2, '0')} năm {printedAt.getFullYear()}
          </div>
          <div style={{ fontWeight: 700, marginTop: 4 }}>{tm.manager.toUpperCase()}</div>
          <div className="pr-muted" style={{ fontStyle: 'italic' }}>
            (Ký và ghi rõ họ tên)
          </div>
          <div style={{ height: 64 }} />
        </div>
      </div>
    </div>,
    document.body,
  );
}

/** v1.8: điểm danh theo danh sách lớp (docs/03 Mục 14.5) – chip tổng hợp (bấm để lọc) + bảng theo người. */
function RosterSection({ roster, className }: { roster: RosterReport; className: string | null }) {
  const tm = useTerms();
  const [filter, setFilter] = useState<RosterFilter>('ALL');
  const [query, setQuery] = useState('');
  const rows = useMemo(() => sortRosterRows(roster.rows), [roster]);
  const visible = useMemo(() => filterRoster(rows, filter, query), [rows, filter, query]);
  const chips = rosterChips(roster.summary);
  return (
    <div className="mb-5">
      <Card
        title="Điểm danh theo danh sách lớp"
        subtitle={`${className ? `Lớp ${className} · ` : ''}Theo ${tm.userCode} – người ngoài danh sách được cho vào tính là Khách`}
        icon={<Users className="h-4 w-4" />}
        bodyClassName="p-0"
      >
        <div className="flex flex-wrap items-center gap-2 border-b border-line px-5 py-3">
          {chips.map((c) => {
            const active = filter === c.key;
            return (
              <button
                key={c.key}
                type="button"
                aria-pressed={active}
                onClick={() => setFilter(active ? 'ALL' : c.key)}
                title={active ? 'Bỏ lọc' : `Chỉ hiện: ${c.label}`}
                className={cx(
                  'inline-flex h-8 items-center gap-2 rounded-lg border px-2.5 text-xs transition-colors',
                  active ? 'border-accent/60 bg-accent/[0.08] text-ink' : 'border-line bg-surface2/60 text-muted hover:border-line-strong hover:text-ink',
                )}
              >
                <span className={cx('h-1.5 w-1.5 rounded-full', c.value ? TONE_BG[c.tone] : 'bg-line-strong')} />
                {c.label}
                <span className={cx('num text-sm font-semibold', c.value ? 'text-ink' : 'text-muted')}>{c.display}</span>
              </button>
            );
          })}
          <div className="relative ml-auto w-full sm:w-64">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted" />
            <input
              className="field pl-9"
              placeholder={`Tìm ${tm.userCode}, họ tên, máy...`}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              aria-label="Tìm trong điểm danh theo danh sách lớp"
            />
          </div>
        </div>
        {!visible.length ? (
          rows.length ? (
            <Empty
              compact
              icon={<Search />}
              title="Không có dòng phù hợp"
              action={
                <Button
                  size="sm"
                  onClick={() => {
                    setFilter('ALL');
                    setQuery('');
                  }}
                >
                  Xóa bộ lọc
                </Button>
              }
            />
          ) : (
            <Empty compact icon={<Users />} title={`Lớp chưa có ${tm.user} nào`} />
          )
        ) : (
          <div className="max-h-[520px] overflow-auto">
            <table className="table-base min-w-[860px]">
              <thead>
                <tr>
                  <th className="w-36">{tm.UserCode}</th>
                  <th>Họ tên</th>
                  <th>Trạng thái</th>
                  <th>Máy</th>
                  <th>Giờ vào</th>
                  <th>Giờ rời</th>
                  <th>Xác thực</th>
                </tr>
              </thead>
              <tbody>
                {visible.map((x) => (
                  <tr key={`${x.studentCode}:${x.inRoster}`}>
                    <td className="font-mono text-sm">{x.studentCode}</td>
                    <td className="font-medium">{x.fullName}</td>
                    <td>
                      <span className="flex items-center gap-1.5">
                        <Badge tone={ROSTER_TONE[x.status]} size="sm" dot>
                          {ROSTER_LABEL[x.status]}
                        </Badge>
                        {!x.inRoster && (
                          <Badge tone="info" size="sm" title="Không có trong danh sách lớp">
                            Khách
                          </Badge>
                        )}
                      </span>
                    </td>
                    <td className={cx('text-sm', !x.computerName && 'text-muted')}>{x.computerName ?? '—'}</td>
                    <td className={cx('num whitespace-nowrap text-sm', !rosterJoinTime(x) && 'text-muted')}>{fmtTime(rosterJoinTime(x))}</td>
                    <td className={cx('num whitespace-nowrap text-sm', !x.leftAt && 'text-muted')}>{fmtTime(x.leftAt)}</td>
                    <td className="text-sm">{rosterAuth(x) || <span className="text-muted">—</span>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  );
}

export default function SessionReport() {
  const tm = useTerms();
  // ADMIN: chỉ xem + xuất Excel/PDF (sửa điểm danh do giảng viên phụ trách thực hiện).
  const readOnly = useOversight();
  const roomNameOf = useRoomNameOf();
  const { id: idParam } = useParams();
  const id = Number(idParam);
  const navigate = useNavigate();
  const roomId = useComputers((s) => s.roomId);
  const activeId = useRoomExtras((s) => s.session?.id ?? null);
  const [r, setR] = useState<Report | null>(null);
  const [error, setError] = useState<{ status: number; message: string } | null>(null);
  const [loading, setLoading] = useState(false);
  const [filter, setFilter] = useState<AttendanceFilter>('ALL');
  const [query, setQuery] = useState('');
  const [tab, setTab] = useState<Tab>('alerts');
  const [exporting, setExporting] = useState<'xlsx' | 'pdf' | null>(null);
  const seq = useRef(0);
  // v1.11: tin nhắn của buổi (tab Hội thoại + sheet Excel) – tải khi mở tab / xuất Excel; null = chưa tải, 'error' = Server không trả.
  const [msgs, setMsgs] = useState<RoomMessage[] | null | 'error'>(null);
  const loadMessages = useCallback(async (rep: Report): Promise<RoomMessage[] | null> => {
    try {
      const list = await api.roomMessages(rep.session.roomId, { sessionId: rep.session.id, limit: 500 });
      setMsgs(list);
      return list;
    } catch {
      setMsgs('error');
      return null;
    }
  }, []);
  useEffect(() => setMsgs(null), [id]);
  // v1.13 (18.5): thời gian dùng ứng dụng – 'unsupported' = Server cũ (404/405) → ẩn tab; string = lỗi khác.
  const [usage, setUsage] = useState<AppUsage | null | 'unsupported' | { error: string }>(null);
  const loadUsage = useCallback(async (sid: number): Promise<AppUsage | null> => {
    try {
      const u = await api.sessionAppUsage(sid);
      setUsage(u);
      return u;
    } catch (e) {
      const a = apiError(e);
      setUsage(a.status === 404 || a.status === 405 ? 'unsupported' : { error: a.message });
      return null;
    }
  }, []);
  useEffect(() => {
    setUsage(null);
    if (/^\d+$/.test(idParam ?? '')) void loadUsage(id);
  }, [id, idParam, loadUsage]);
  const usageData = usage && typeof usage === 'object' && 'apps' in usage ? usage : null;

  const load = useCallback(async () => {
    const my = ++seq.current;
    if (!/^\d+$/.test(idParam ?? '')) {
      setError({ status: 404, message: '' });
      return;
    }
    setLoading(true);
    try {
      const rep = await api.sessionReport(id);
      if (my !== seq.current) return;
      setR(rep);
      setError(null);
    } catch (e) {
      if (my !== seq.current) return;
      const a = apiError(e);
      setError({ status: a.status, message: a.message });
    } finally {
      if (my === seq.current) setLoading(false);
    }
  }, [id, idParam]);

  useEffect(() => {
    setR(null);
    setError(null);
    const off = realtime.onConnected(load);
    if (!realtime.isConnected) void load();
    return off;
  }, [load]);

  const open = r ? !r.session.endedAt : false;
  // Buổi đang diễn ra → làm mới 30 s/lần và khi buổi kết thúc.
  useEffect(() => {
    if (!open) return;
    const t = setInterval(() => document.visibilityState === 'visible' && void load(), 30_000);
    return () => clearInterval(t);
  }, [open, load]);
  useEffect(() => {
    if (r && open && activeId !== r.session.id) void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeId]);

  // Đổi sang phòng khác (hoặc mất quyền phòng của buổi) → về danh sách buổi học của phòng mới.
  const firstRoom = useRef(roomId);
  useEffect(() => {
    // ADMIN giám sát mọi phòng → đổi phòng đang chọn không rời báo cáo.
    if (!readOnly && roomId !== firstRoom.current && r && r.session.roomId !== roomId) navigate('/sessions', { replace: true });
  }, [roomId, r, navigate, readOnly]);

  // Lần đầu mở báo cáo → chọn sẵn tab sự kiện đầu tiên có dữ liệu (không bắt giảng viên bấm qua các tab rỗng).
  const tabPicked = useRef<number | null>(null);
  useEffect(() => {
    if (!r || tabPicked.current === r.session.id) return;
    tabPicked.current = r.session.id;
    const first = (['alerts', 'violations', 'appBlocks', 'commands'] as const).find((k) => r[k].length > 0);
    setTab(first ?? 'alerts');
  }, [r]);
  const attendanceRef = useRef<HTMLDivElement>(null);
  const eventsRef = useRef<HTMLDivElement>(null);
  const scrollTo = (el: HTMLElement | null) => requestAnimationFrame(() => el?.scrollIntoView({ behavior: 'smooth', block: 'start' }));
  const showAttendance = (f: AttendanceFilter) => {
    setFilter(f);
    setQuery('');
    scrollTo(attendanceRef.current);
  };

  // v1.7: sửa tay điểm danh lưu trên Server (mọi máy / mọi tài khoản thấy giống nhau, có nhật ký); số tổng do Server tính lại.
  const [savingKey, setSavingKey] = useState<string | null>(null);
  const updateStatus = async (a: AttendanceRow, value: AttendanceStatus | 'AUTO') => {
    const key = `${a.computerId}:${a.windowsUser ?? ''}`;
    setSavingKey(key);
    try {
      const rep = await api.editAttendance(id, { computerId: a.computerId, windowsUser: a.windowsUser, status: value });
      seq.current++; // bỏ kết quả của lần tải định kỳ đang chạy (dữ liệu cũ)
      setR(rep);
      const label = value === 'AUTO' ? `trạng thái tự động (${STATUS_LABEL[a.autoStatus ?? a.status]})` : `“${STATUS_LABEL[value]}”`;
      toast('success', 'Đã lưu điểm danh', `${a.computerName}${a.windowsUser ? ` · ${a.windowsUser}` : ''} → ${label}`);
    } catch (e) {
      toast('error', 'Không lưu được điểm danh', apiError(e).message);
    } finally {
      setSavingKey(null);
    }
  };

  // Bản trước lưu sửa tay trong localStorage của từng máy → chuyển 1 lần lên Server rồi xóa (không mất dữ liệu đã chỉnh).
  const migrated = useRef(false);
  useEffect(() => {
    if (!r || migrated.current || readOnly) return;
    migrated.current = true;
    const k = `attendance_overrides_${id}`;
    let saved: Record<string, AttendanceStatus> | null = null;
    try {
      saved = JSON.parse(localStorage.getItem(k) ?? 'null');
    } catch {
      saved = null;
    }
    if (!saved) return;
    const todo = r.attendance.filter((a) => {
      const v = saved?.[`${a.computerId}:${a.windowsUser ?? ''}`];
      return v && v !== a.status && !a.overridden;
    });
    void (async () => {
      let last: Report | null = null;
      for (const a of todo) {
        try {
          last = await api.editAttendance(id, { computerId: a.computerId, windowsUser: a.windowsUser, status: saved![`${a.computerId}:${a.windowsUser ?? ''}`] });
        } catch {
          return; // giữ localStorage để thử lại lần sau
        }
      }
      try {
        localStorage.removeItem(k);
      } catch {
        /* bỏ qua */
      }
      if (last) {
        seq.current++;
        setR(last);
        toast('info', 'Đã chuyển điểm danh sửa tay lên máy chủ', `${todo.length} dòng đã chỉnh trước đây được lưu chung cho mọi tài khoản.`);
      }
    })();
  }, [r, id, readOnly]);

  const rows = useMemo(() => (r ? sortAttendance(r.attendance) : []), [r]);
  const sum = useMemo(() => summarizeAttendance(rows), [rows]);
  const visible = useMemo(() => filterAttendance(rows, filter, query), [rows, filter, query]);

  const exportXlsx = async () => {
    if (!r) return;
    setExporting('xlsx');
    try {
      // v1.11: thêm sheet "Hội thoại" (Server cũ không có API → bỏ qua sheet này)
      const m = Array.isArray(msgs) ? msgs : await loadMessages(r);
      // v1.13: thêm sheet "Ứng dụng" (Server cũ không có API → bỏ qua)
      const u = usageData ?? (usage === 'unsupported' ? null : await loadUsage(r.session.id));
      await downloadReportXlsx({ ...r, attendance: rows }, m ?? undefined, u);
      toast('success', 'Đã xuất file Excel', reportFileName(r, 'xlsx'));
    } catch (e) {
      toast('error', 'Không xuất được file Excel', (e as Error).message);
    } finally {
      setExporting(null);
    }
  };
  const exportPdf = async () => {
    if (!r) return;
    const b = window.labmaster;
    if (!b?.saveReportPdf) {
      window.print(); // chế độ trình duyệt: hộp thoại in (chọn "Lưu dưới dạng PDF")
      return;
    }
    setExporting('pdf');
    try {
      const res = await b.saveReportPdf(reportFileName(r, 'pdf'));
      if (res.saved) toast('success', 'Đã lưu file PDF', res.path ?? '');
    } catch (e) {
      toast('error', 'Không xuất được PDF', (e as Error).message);
    } finally {
      setExporting(null);
    }
  };

  if (error && !r) {
    return (
      <Page>
        <PageHeader crumbs={<Back />} title={`Báo cáo ${tm.session}`} />
        <div className="card">
          {error.status === 404 ? (
            <Empty icon={<CalendarCheck />} title={`Không tìm thấy ${tm.session}`}>
              {tm.Session} #{idParam} không tồn tại hoặc đã bị xóa cùng phòng máy.
            </Empty>
          ) : (
            <ErrorState title="Không tải được báo cáo" message={error.message} onRetry={() => void load()} />
          )}
        </div>
      </Page>
    );
  }
  if (!r) {
    return (
      <Page>
        <PageHeader crumbs={<Back />} title={`Báo cáo ${tm.session}`} />
        <Loading text="Đang tổng hợp báo cáo..." />
      </Page>
    );
  }

  const s = r.session;
  const eventCount = r.summary.alerts + r.summary.violations + r.summary.appBlocks;
  const eventHint = eventCount
    ? [
        r.summary.alerts && `${r.summary.alerts} cảnh báo`,
        r.summary.violations && `${r.summary.violations} vi phạm`,
        r.summary.appBlocks && `${r.summary.appBlocks} ứng dụng bị chặn`,
      ]
        .filter(Boolean)
        .join(' · ')
    : 'Không có sự kiện bất thường';
  const tabRows: Record<Exclude<Tab, 'apps'>, { head: string[]; rows: React.ReactNode[][]; empty: string }> = {
    alerts: {
      head: ['Thời điểm', 'Máy', 'Chỉ số', 'Giá trị', 'Trạng thái'],
      rows: r.alerts.map((a) => [
        fmtTime(a.time),
        a.computerName,
        label(METRIC_LABEL, a.metric),
        a.value == null ? '—' : `${Math.round(a.value)}%`,
        a.status === 'OPEN' ? (
          <Badge tone="crit" size="sm" dot>
            Đang vượt ngưỡng
          </Badge>
        ) : (
          <Badge tone="ok" size="sm">
            Đã bình thường
          </Badge>
        ),
      ]),
      empty: 'Không có cảnh báo tài nguyên',
    },
    violations: {
      head: ['Thời điểm', 'Máy', tm.Exam, 'Loại vi phạm', 'Chi tiết'],
      rows: r.violations.map((v) => [fmtTime(v.time), v.computerName, v.examTitle ?? '—', label(VIOLATION_LABEL, v.type), <span className="font-mono text-xs text-muted">{v.detail || '—'}</span>]),
      empty: 'Không có vi phạm thi',
    },
    appBlocks: {
      head: ['Thời điểm', 'Máy', 'Ứng dụng', 'Tiêu đề cửa sổ', 'Kết quả'],
      rows: r.appBlocks.map((b) => [
        fmtTime(b.time),
        b.computerName,
        <span className="font-mono text-xs">{b.processName}</span>,
        b.windowTitle ? (
          <span className="block max-w-[320px] truncate" title={b.windowTitle}>
            {b.windowTitle}
          </span>
        ) : (
          <span className="text-muted">—</span>
        ),
        b.action === 'KILLED' ? <Badge tone="warn" size="sm">Đã tắt</Badge> : <Badge tone="crit" size="sm">Không tắt được</Badge>,
      ]),
      empty: 'Không có ứng dụng nào bị chặn',
    },
    commands: {
      head: ['Thời điểm', 'Người thực hiện', 'Lệnh', 'Đối tượng', 'Chi tiết'],
      rows: r.commands.map((c) => [
        fmtTime(c.time),
        c.username ?? '—',
        label(AUDIT_ACTION_LABEL, c.action),
        c.target ?? '—',
        c.details ? (
          <span className="block max-w-[360px] truncate text-muted" title={c.details}>
            {fmtAuditDetails(c.action, c.details, roomNameOf)}
          </span>
        ) : (
          <span className="text-muted">—</span>
        ),
      ]),
      empty: 'Không có lệnh nào',
    },
    conversation: {
      head: ['Thời điểm', 'Chiều', 'Máy', 'Người gửi', 'Nội dung', 'Trạng thái'],
      rows: (Array.isArray(msgs) ? groupRoomMessages(msgs) : []).map((it) =>
        it.kind === 'teacher'
          ? [
              fmtTime(it.createdAt),
              <Badge tone="accent" size="sm">{tm.Manager} → máy</Badge>,
              <span className="block max-w-[220px] truncate" title={it.computerNames.join(', ')}>
                {it.recipients === 1 ? it.computerNames[0] : `${it.recipients} máy`}
              </span>,
              it.senderName ?? '—',
              <span className="block max-w-[360px] whitespace-pre-wrap break-words">
                {it.level && it.level !== 'INFO' && <b className="mr-1 text-warn">[{LEVEL_LABEL[it.level]}]</b>}
                {it.body}
              </span>,
              <span className="num text-xs text-muted">{it.understood}/{it.recipients} đã hiểu</span>,
            ]
          : [
              fmtTime(it.message.createdAt),
              <Badge tone="warn" size="sm">{tm.User} → {tm.manager}</Badge>,
              it.message.computerName,
              [it.message.studentName, it.message.studentCode].filter(Boolean).join(' · ') || '—',
              <span className="block max-w-[360px] whitespace-pre-wrap break-words">{it.message.body}</span>,
              <span className="text-xs text-muted">{it.message.readAt ? 'Đã đọc' : 'Chưa đọc'}</span>,
            ],
      ),
      empty: msgs === 'error' ? 'Không tải được tin nhắn (máy chủ chưa hỗ trợ hoặc mất kết nối)' : msgs == null ? 'Đang tải tin nhắn...' : `Không có tin nhắn nào trong ${tm.session}`,
    },
  };
  const comm = r.communication;
  const topApps = r.topApps?.length ? [...r.topApps].sort((a, b) => b.seconds - a.seconds) : null;
  const cardCount = 4 + (comm ? 1 : 0) + (topApps ? 1 : 0);

  return (
    <Page>
      <PageHeader
        crumbs={<Back />}
        eyebrow={`${tm.Session} #${s.id} · ${s.roomName ?? ''}${s.className ? ` · Lớp ${s.className}` : ''}`}
        title={
          <span className="flex flex-wrap items-center gap-3">
            {s.title}
            {open ? (
              <Badge tone="ok" dot pulse>
                Đang diễn ra
              </Badge>
            ) : (
              <Badge tone="muted">Đã kết thúc</Badge>
            )}
          </span>
        }
        subtitle={
          <>
            <span className="num">{fmtDateTime(s.startedAt)}</span> → <span className="num">{s.endedAt ? fmtDateTime(s.endedAt) : 'nay'}</span> ·{' '}
            {fmtMinutes(s.durationMinutes ?? (Date.now() - Date.parse(s.startedAt)) / 60000)} · {tm.manager} {byWhom(s.startedByUsername, s.endedByUsername)}
            {open && ' · số liệu tạm thời, tự làm mới mỗi 30 giây'}
          </>
        }
        actions={
          <>
            <Button icon={<RefreshCw className={cx('h-4 w-4', loading && 'animate-spin')} />} onClick={() => void load()} disabled={loading}>
              Làm mới
            </Button>
            <Button icon={<FileSpreadsheet className="h-4 w-4" />} loading={exporting === 'xlsx'} disabled={exporting === 'pdf'} onClick={() => void exportXlsx()} title="Tải báo cáo dạng bảng tính Excel (.xlsx)">
              Xuất Excel
            </Button>
            <Button variant="primary" icon={<FileDown className="h-4 w-4" />} loading={exporting === 'pdf'} disabled={exporting === 'xlsx'} onClick={() => void exportPdf()} title={`Lưu bản in A4 (PDF) có chữ ký ${tm.manager}`}>
              Xuất PDF
            </Button>
          </>
        }
      />

      {readOnly && <OversightCallout />}
      {error && (
        <Callout tone="warn" icon={<AlertTriangle />} className="mb-4">
          Không làm mới được báo cáo: {error.message}. Đang hiển thị số liệu lần tải trước.
        </Callout>
      )}

      <div className={cx('mb-5 grid grid-cols-2 gap-4', cardCount === 6 ? 'lg:grid-cols-3 xl:grid-cols-6' : cardCount === 5 ? 'lg:grid-cols-5' : 'lg:grid-cols-4')}>
        <StatCard
          label="Có mặt"
          value={`${r.summary.present}/${r.summary.totalComputers}`}
          icon={<UserCheck className="h-4 w-4" />}
          tone={r.summary.present ? 'ok' : 'muted'}
          hint={`${pctOf(r.summary.present, r.summary.totalComputers)}% số máy · gồm cả đi trễ`}
          onClick={() => showAttendance('ALL')}
          actionLabel="Xem toàn bộ danh sách điểm danh"
        />
        <StatCard
          label="Đi trễ"
          value={r.summary.late}
          icon={<Clock className="h-4 w-4" />}
          tone={r.summary.late ? 'warn' : 'muted'}
          hint={`Vào sau 15 phút đầu ${tm.session}`}
          onClick={r.summary.late ? () => showAttendance('LATE') : undefined}
          actionLabel="Lọc các máy đi trễ"
        />
        <StatCard
          label="Vắng"
          value={r.summary.absent}
          icon={<UserX className="h-4 w-4" />}
          tone="muted"
          hint={r.summary.excused ? `Không tính ${r.summary.excused} máy vắng có phép` : `Máy không kết nối trong ${tm.session}`}
          onClick={r.summary.absent ? () => showAttendance('ABSENT') : undefined}
          actionLabel="Lọc các máy vắng"
        />
        <StatCard
          label="Sự kiện"
          value={eventCount}
          icon={<AlertTriangle className="h-4 w-4" />}
          tone={eventCount ? 'crit' : 'muted'}
          hint={<span title={eventHint}>{eventHint}</span>}
          onClick={eventCount ? () => scrollTo(eventsRef.current) : undefined}
          actionLabel={`Xem chi tiết sự kiện trong ${tm.session}`}
        />
        {comm && (
          <StatCard
            label="Hội thoại"
            value={comm.teacherMessages + comm.studentMessages}
            icon={<MessagesSquare className="h-4 w-4" />}
            tone={comm.handRaises || comm.studentMessages ? 'info' : 'muted'}
            hint={
              <span title={`${comm.teacherMessages} tin ${tm.manager} gửi (đếm theo lượt gửi) · ${comm.studentMessages} tin ${tm.user} gửi · ${comm.handRaises} lần giơ tay · chờ hỗ trợ trung bình ${fmtAvgWait(comm.avgHandWaitSeconds)}`}>
                {comm.handRaises} lần giơ tay · chờ TB {fmtAvgWait(comm.avgHandWaitSeconds)}
              </span>
            }
            onClick={() => {
              setTab('conversation');
              if (msgs == null) void loadMessages(r);
              scrollTo(eventsRef.current);
            }}
            actionLabel="Xem tin nhắn trong buổi"
          />
        )}
        {topApps && (
          <StatCard
            label="Ứng dụng dùng nhiều"
            value={friendlyAppName(topApps[0].process)}
            icon={<AppWindow className="h-4 w-4" />}
            tone="accent"
            hint={<span title={topAppsLine(topApps, 5)}>{topApps.length > 1 ? topAppsLine(topApps.slice(1), 2) : fmtUsage(topApps[0].seconds)}</span>}
            onClick={
              usage === 'unsupported'
                ? undefined
                : () => {
                    setTab('apps');
                    if (!usageData) void loadUsage(r.session.id);
                    scrollTo(eventsRef.current);
                  }
            }
            actionLabel="Xem thời gian dùng ứng dụng của buổi"
          />
        )}
      </div>

      <div ref={attendanceRef} className="mb-5 scroll-mt-4">
        <Card title="Điểm danh" subtitle={`Theo máy và tài khoản Windows – một máy đổi tài khoản giữa ${tm.session} sẽ có 2 dòng`} icon={<UserCheck className="h-4 w-4" />} bodyClassName="p-0">
          <div className="flex flex-wrap items-center gap-2.5 border-b border-line px-5 py-3">
            <Segmented
              label="Lọc điểm danh"
              value={filter}
              onChange={setFilter}
              items={[
                { key: 'ALL', label: 'Tất cả', count: sum.counts.ALL },
                { key: 'PRESENT', label: STATUS_LABEL.PRESENT, count: sum.counts.PRESENT, tone: 'ok' },
                { key: 'LATE', label: STATUS_LABEL.LATE, count: sum.counts.LATE, tone: 'warn' },
                { key: 'ABSENT', label: STATUS_LABEL.ABSENT, count: sum.counts.ABSENT, tone: 'muted' },
                { key: 'EXCUSED', label: STATUS_LABEL.EXCUSED, count: sum.counts.EXCUSED ?? 0, tone: 'info' },
              ]}
            />
            <div className="relative ml-auto w-full sm:w-64">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted" />
              <input className="field pl-9" placeholder="Tìm máy, tài khoản, IP, chỗ ngồi..." value={query} onChange={(e) => setQuery(e.target.value)} aria-label="Tìm trong danh sách điểm danh" />
            </div>
          </div>
          {!visible.length ? (
            rows.length ? (
              <Empty
                compact
                icon={<Search />}
                title="Không có dòng phù hợp"
                action={
                  <Button
                    size="sm"
                    onClick={() => {
                      setFilter('ALL');
                      setQuery('');
                    }}
                  >
                    Xóa bộ lọc
                  </Button>
                }
              >
                Thử từ khóa khác hoặc chọn “Tất cả”.
              </Empty>
            ) : (
              <Empty compact icon={<UserCheck />} title="Chưa có dữ liệu điểm danh">
                Máy được điểm danh khi kết nối tới máy chủ trong lúc {tm.session} diễn ra.
              </Empty>
            )
          ) : (
            <div className="max-h-[520px] overflow-auto">
              <table className="table-base min-w-[860px]">
                <thead>
                  <tr>
                    <th className="w-14">Chỗ</th>
                    <th>Máy</th>
                    <th>Tài khoản Windows</th>
                    <th>Trạng thái</th>
                    <th>Vào lần đầu</th>
                    <th>Lần cuối</th>
                    <th className="text-right">Thời gian trực tuyến</th>
                  </tr>
                </thead>
                <tbody>
                  {visible.map((a, i) => (
                    <tr key={`${a.computerId}:${a.windowsUser ?? ''}:${i}`}>
                      <td className={cx('num font-semibold', !a.seat && 'font-normal text-muted')}>{a.seat ?? '—'}</td>
                      <td>
                        <Link to={`/computers/${a.computerId}`} className="text-sm font-medium hover:text-accent hover:underline" title="Mở chi tiết máy">
                          {a.computerName}
                        </Link>
                        {a.ipAddress && <div className="num text-2xs text-muted">{a.ipAddress}</div>}
                      </td>
                      <td className="font-mono text-xs">{a.windowsUser || <span className="font-sans text-muted">—</span>}</td>
                      <td>
                        <span className="flex items-center gap-2">
                          <Badge tone={ATTENDANCE_TONE[a.status]} size="sm" dot>
                            {STATUS_LABEL[a.status]}
                          </Badge>
                          {a.overridden && (
                            <span
                              className="text-2xs text-info"
                              title={[
                                `Sửa tay${a.overriddenBy ? ` bởi ${a.overriddenBy}` : ''}${a.overriddenAt ? ` lúc ${fmtDateTime(a.overriddenAt)}` : ''}`,
                                a.autoStatus ? `Tự động: ${STATUS_LABEL[a.autoStatus]}` : '',
                                a.note ? `Ghi chú: ${a.note}` : '',
                              ]
                                .filter(Boolean)
                                .join('\n')}
                            >
                              sửa tay
                            </span>
                          )}
                          {a.online && open && <span className="text-2xs text-ok">đang online</span>}
                          {!readOnly && (
                          <select
                            className="cursor-pointer rounded border border-line bg-surface2 px-1.5 py-0.5 text-2xs text-muted transition hover:border-line-strong hover:text-ink disabled:cursor-wait disabled:opacity-60"
                            value={a.overridden ? a.status : 'AUTO'}
                            disabled={savingKey === `${a.computerId}:${a.windowsUser ?? ''}`}
                            aria-label={`Đổi trạng thái điểm danh ${a.computerName}`}
                            title={`Đổi trạng thái điểm danh thủ công (vd. ${tm.user} đã xin nghỉ qua mail) – lưu trên máy chủ, ghi nhật ký`}
                            onChange={(e) => void updateStatus(a, e.target.value as AttendanceStatus | 'AUTO')}
                          >
                            <option value="AUTO">Tự động ({STATUS_LABEL[a.autoStatus ?? a.status]})</option>
                            <option value="PRESENT">Đúng giờ</option>
                            <option value="LATE">Đi trễ</option>
                            <option value="ABSENT">Vắng</option>
                            <option value="EXCUSED">Vắng có phép</option>
                          </select>
                          )}
                        </span>
                      </td>
                      <td className={cx('num whitespace-nowrap text-sm', !a.firstSeen && 'text-muted')}>{fmtTime(a.firstSeen)}</td>
                      <td className={cx('num whitespace-nowrap text-sm', !a.lastSeen && 'text-muted')}>{fmtTime(a.lastSeen)}</td>
                      <td className={cx('num text-right text-sm', (a.status === 'ABSENT' || a.status === 'EXCUSED') && 'text-muted')}>
                        {a.status === 'ABSENT' || a.status === 'EXCUSED' ? '—' : fmtMinutes(a.onlineMinutes)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      </div>

      {r.roster && <RosterSection roster={r.roster} className={s.className ?? null} />}

      <div ref={eventsRef} className="mb-6 scroll-mt-4">
        <Card title={`Sự kiện trong ${tm.session}`} icon={<ShieldAlert className="h-4 w-4" />} bodyClassName="p-0">
          <Tabs
            className="px-3"
            value={tab}
            onChange={(k) => {
              setTab(k);
              if (k === 'conversation' && msgs !== null && msgs !== 'error') return;
              if (k === 'apps' && (open || !usageData)) void loadUsage(r.session.id);
              if (k === 'conversation') void loadMessages(r);
            }}
            items={[
              { key: 'alerts', label: 'Cảnh báo tài nguyên', icon: <BellRing />, count: r.alerts.length, tone: 'warn' },
              { key: 'violations', label: 'Vi phạm thi', icon: <ShieldAlert />, count: r.violations.length, tone: 'crit' },
              { key: 'appBlocks', label: 'Ứng dụng bị chặn', icon: <Ban />, count: r.appBlocks.length, tone: 'warn' },
              { key: 'commands', label: `Lệnh ${tm.manager}`, icon: <Terminal />, count: r.commands.length },
              {
                key: 'conversation',
                label: 'Hội thoại',
                icon: <MessagesSquare />,
                count: Array.isArray(msgs) ? groupRoomMessages(msgs).length : comm ? comm.teacherMessages + comm.studentMessages : undefined,
                tone: 'info',
              },
              ...(usage === 'unsupported'
                ? []
                : [{ key: 'apps' as const, label: 'Ứng dụng', icon: <AppWindow />, count: usageData ? usageData.apps.length : undefined }]),
            ]}
          />
          {tab === 'apps' ? (
            <AppUsagePanel usage={usageData} error={usage && typeof usage === 'object' && 'error' in usage ? usage.error : null} />
          ) : (
            <SimpleTable {...tabRows[tab as Exclude<Tab, 'apps'>]} />
          )}
        </Card>
      </div>

      <PrintView r={r} />
    </Page>
  );
}
