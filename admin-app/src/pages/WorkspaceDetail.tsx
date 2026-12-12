import { AlarmClockPlus, ArrowLeft, CheckCircle2, ClipboardCheck, Clock, Download, FileArchive, FolderDown, FolderKanban, Inbox, Monitor, Pencil, Play, RotateCcw, ScanSearch, Square, Trash2, XCircle } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { api } from '../api/endpoints';
import { apiError, errorMessage } from '../api/http';
import { realtime } from '../api/realtime';
import type { WorkspaceDetail as Detail, WorkspaceDispatch, WorkspaceProgressEvent, WorkspaceRow } from '../api/types';
import { Badge, Button, Callout, ConfirmDialog, Empty, ErrorState, Loading, Modal, Page, PageHeader, Segmented, StatCard, TONE_TEXT, Tabs, cx, toast } from '../components/ui';
import { GradeStatusBadge, GradingTab, useWorkspaceGrading } from '../components/GradingPanel';
import { SimilarityTab } from '../components/SimilarityPanel';
import { cellGrade, fmtScoreOf, isGradePending, scoreTone } from '../lib/grading';
import { OversightCallout, useOversight } from '../components/Oversight';
import { useNow } from '../hooks/useNow';
import { listPathFor } from '../lib/training';
import { downloadBytes } from '../lib/csv';
import { fmtDateTime, fmtTime } from '../lib/format';
import {
  clockOffset,
  deadlineInfo,
  fmtBytes,
  lateMinutes,
  mergeRow,
  rowCounts,
  rowStateLabel,
  safeName,
  saveAllFolderName,
  sortRows,
  WS_EXTEND_OPTIONS,
} from '../lib/workspace';
import { useComputers } from '../store/computerStore';
import { useTerms } from '../store/termsStore';
import { WorkspaceStatusPill } from './Workspaces';

type Confirm =
  | { kind: 'start' }
  | { kind: 'collect' }
  | { kind: 'recollect' }
  | { kind: 'recollectOne'; row: WorkspaceRow }
  | { kind: 'close' }
  | { kind: 'delete' };

type DetailTab = 'machines' | 'grading' | 'similarity';

const dispatchText = (r: WorkspaceDispatch, verb: string) =>
  `${verb} ${r.dispatched} máy` + (r.skippedOffline.length ? ` · ${r.skippedOffline.length} máy ngoại tuyến sẽ nhận khi kết nối lại` : '');

/** Chi tiết bài tập (docs/06 Mục 8): đồng hồ theo giờ Server, nút điều hành theo trạng thái, bảng từng máy realtime. */
export default function WorkspaceDetail() {
  const tm = useTerms();
  // ADMIN: chỉ xem + tải file (phát / gia hạn / thu / kết thúc / xóa do giảng viên phụ trách thực hiện).
  const readOnly = useOversight();
  const navigate = useNavigate();
  const raw = useParams().id ?? '';
  const id = /^\d+$/.test(raw) ? Number(raw) : NaN;
  const validId = Number.isFinite(id);
  const [ws, setWs] = useState<Detail | null>(null);
  const [rows, setRows] = useState<WorkspaceRow[]>([]);
  const [offset, setOffset] = useState(0);
  const [error, setError] = useState<{ status: number; message: string } | null>(null);
  const [confirm, setConfirm] = useState<Confirm | null>(null);
  const [busy, setBusy] = useState(false);
  const [extendOpen, setExtendOpen] = useState(false);
  const [extendMin, setExtendMin] = useState<string>('10');
  const [downloading, setDownloading] = useState<string | null>(null);
  const [tab, setTab] = useState<DetailTab>('machines');
  const computers = useComputers((s) => s.computers);
  // Dòng realtime nhận được trong lúc GET chi tiết đang chạy → áp lại lên snapshot (mới hơn snapshot).
  const pendingRows = useRef(new Map<number, WorkspaceRow>());

  const seq = useRef(0);
  const sync = useCallback(async () => {
    const my = ++seq.current;
    if (!validId) {
      setError({ status: 404, message: '' });
      return;
    }
    pendingRows.current = new Map();
    try {
      const d = await api.workspace(id);
      if (my !== seq.current) return;
      setOffset(clockOffset(d.serverNow, Date.now()));
      let next = sortRows(d.rows ?? []);
      for (const r of pendingRows.current.values()) next = mergeRow(next, r);
      setWs(d);
      setRows(next);
      setError(null);
    } catch (e) {
      if (my === seq.current) {
        const a = apiError(e);
        setError({ status: a.status, message: a.message || errorMessage(e) });
      }
    }
  }, [id, validId]);

  // Mỗi lần STOMP kết nối lại → GET chi tiết (không phụ thuộc sự kiện đã lỡ).
  useEffect(() => {
    seq.current++;
    setWs(null);
    setRows([]);
    setError(null);
    const off = realtime.onConnected(sync);
    if (!realtime.isConnected) void sync();
    return off;
  }, [sync]);

  // Tiến độ realtime: `row` → gộp vào bảng; `row` = null → bài tập đổi trạng thái / gia hạn → tải lại đầu trang.
  useEffect(() => {
    if (!validId) return;
    return realtime.subscribe(`/topic/workspaces/${id}/progress`, (ev: WorkspaceProgressEvent) => {
      if (ev.workspaceId !== id) return;
      setWs((w) => (w && (w.status !== ev.status || w.deadlineAt !== ev.deadlineAt) ? { ...w, status: ev.status, deadlineAt: ev.deadlineAt } : w));
      if (ev.row) {
        const r = ev.row;
        pendingRows.current.set(r.computerId, r);
        setRows((rs) => mergeRow(rs, r));
      } else {
        void sync();
      }
    });
  }, [id, validId, sync]);

  const live = ws?.status === 'RUNNING' || ws?.status === 'COLLECTING';
  const now = useNow(1000, live);
  const dl = useMemo(() => (live ? deadlineInfo(ws?.deadlineAt, offset, now) : null), [live, ws?.deadlineAt, offset, now]);
  const counts = useMemo(() => rowCounts(rows), [rows]);
  // v1.16 – chấm tự động + độ giống (Server cũ: 404 ở /grading → ẩn 2 tab).
  const grading = useWorkspaceGrading(id, validId && ws != null, counts.submitted);
  const gradeById = useMemo(() => new Map((grading.grades?.rows ?? []).map((g) => [g.computerId, g])), [grading.grades]);
  const showGrading = grading.supported === true;
  const showScoreCol = showGrading || rows.some((r) => r.grade != null);
  useEffect(() => {
    if (grading.supported === false) setTab('machines');
  }, [grading.supported]);
  useEffect(() => {
    setTab('machines');
  }, [id]);
  const isOnline = (r: WorkspaceRow) => {
    const c = computers[r.computerId];
    return c ? c.status !== 'OFFLINE' : r.online;
  };
  const missingOnline = rows.filter((r) => r.state !== 'SUBMITTED' && isOnline(r)).length;

  const run = async (c: Confirm) => {
    if (!ws) return;
    setBusy(true);
    try {
      switch (c.kind) {
        case 'start': {
          const r = await api.startWorkspace(id);
          toast('success', `Đã phát đề "${ws.title}"`, dispatchText(r, 'Gửi tới'));
          break;
        }
        case 'collect':
        case 'recollect': {
          const r = await api.collectWorkspace(id);
          toast('info', c.kind === 'collect' ? 'Đang thu bài' : 'Đang thu lại máy còn thiếu', dispatchText(r, 'Yêu cầu nộp tới'));
          break;
        }
        case 'recollectOne': {
          const r = await api.collectWorkspace(id, [c.row.computerId]);
          toast('info', `Đang thu lại ${c.row.computerName}`, r.skippedOffline.length ? 'Máy đang ngoại tuyến – sẽ thu khi máy kết nối lại' : undefined);
          break;
        }
        case 'close':
          await api.closeWorkspace(id);
          toast('success', `Đã kết thúc "${ws.title}"`);
          break;
        case 'delete':
          await api.deleteWorkspace(id);
          toast('success', `Đã xóa bài tập "${ws.title}"`);
          setConfirm(null);
          navigate('/workspaces');
          return;
      }
      setConfirm(null);
      await sync();
    } catch (e) {
      const a = apiError(e);
      const msg =
        c.kind === 'start' && a.status === 409 ? 'Phòng này đang có một bài tập khác đang làm / đang thu – kết thúc bài đó trước.' : a.message || errorMessage(e);
      toast('error', 'Thao tác không thành công', msg);
    } finally {
      setBusy(false);
    }
  };

  const doExtend = async () => {
    const m = Number(extendMin);
    setBusy(true);
    try {
      const d = await api.extendWorkspace(id, m);
      toast('success', `Đã gia hạn thêm ${m} phút`, d?.deadlineAt ? `Hạn mới: ${fmtTime(d.deadlineAt).slice(0, 5)}` : undefined);
      setExtendOpen(false);
      await sync();
    } catch (e) {
      toast('error', 'Không gia hạn được', errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  const download = async (key: string, fn: () => Promise<{ data: ArrayBuffer; fileName: string | null }>, fallbackName: string) => {
    setDownloading(key);
    try {
      const r = await fn();
      downloadBytes(r.fileName || fallbackName, r.data, 'application/zip');
    } catch (e) {
      toast('error', 'Không tải được file', errorMessage(e));
    } finally {
      setDownloading(null);
    }
  };

  const saveAll = async () => {
    if (!ws) return;
    setDownloading('all');
    try {
      const r = await api.workspaceSubmissionsZip(id);
      const bridge = window.labmaster;
      const folder = saveAllFolderName(ws.title);
      if (!bridge?.workspaceSaveAll) {
        downloadBytes(`${folder}.zip`, r.data, 'application/zip');
        return;
      }
      const res = await bridge.workspaceSaveAll({ suggestedName: folder, data: r.data });
      if (res.error) toast('error', 'Không lưu được bài nộp', res.error);
      else if (res.saved && res.path) {
        const dir = res.path;
        toast('success', 'Đã lưu bài nộp', `${res.count ?? 0} file vào ${dir}`, {
          action: bridge.workspaceOpenFolder ? { label: 'Mở thư mục', onClick: () => void bridge.workspaceOpenFolder?.(dir) } : undefined,
        });
      }
    } catch (e) {
      toast('error', 'Không tải được bài nộp', errorMessage(e));
    } finally {
      setDownloading(null);
    }
  };

  if (error && !ws) {
    return (
      <Page>
        <PageHeader crumbs={<Back />} title="Chi tiết bài tập" />
        <div className="card">
          {error.status === 404 ? (
            <Empty icon={<FolderKanban />} title="Không tìm thấy bài tập">
              Bài tập #{raw} không tồn tại hoặc đã bị xóa.
            </Empty>
          ) : (
            <ErrorState title="Không tải được bài tập" message={error.message} onRetry={() => void sync()} />
          )}
        </div>
      </Page>
    );
  }
  if (!ws) {
    return (
      <Page>
        <PageHeader crumbs={<Back />} title="Chi tiết bài tập" />
        <Loading text="Đang tải bài tập..." />
      </Page>
    );
  }

  const overdue = !!dl?.overdue;
  const canExtend = live && !readOnly;
  const canDelete = !readOnly && (ws.status === 'DRAFT' || ws.status === 'CLOSED');

  return (
    <Page>
      <PageHeader
        crumbs={<Back />}
        eyebrow={`Bài tập #${ws.id}`}
        title={
          <span className="flex flex-wrap items-center gap-3">
            {ws.title}
            <WorkspaceStatusPill status={ws.status} size="md" />
          </span>
        }
        subtitle={
          <>
            Đề: <span className="font-mono text-xs">{ws.fileName ?? ws.folderName}</span>
            {ws.fileCount != null && <> · {ws.fileCount} file</>} · {fmtBytes(ws.fileSize)} · {ws.durationMinutes} phút
            {ws.createdByUsername && <> · Tạo bởi {ws.createdByUsername}</>}
            {ws.startedAt && <> · Phát lúc {fmtDateTime(ws.startedAt)}</>}
            {ws.deadlineAt && <> · Hạn nộp {fmtTime(ws.deadlineAt).slice(0, 5)}</>}
            {ws.closedAt && <> · Kết thúc {fmtTime(ws.closedAt).slice(0, 5)}</>}
          </>
        }
        actions={
          <>
            <Button
              icon={<FileArchive className="h-4 w-4" />}
              loading={downloading === 'starter'}
              disabled={downloading != null}
              onClick={() => void download('starter', () => api.workspaceStarter(id), `${safeName(ws.title)}.zip`)}
            >
              Tải file đề
            </Button>
            {counts.submitted > 0 && (
              <Button
                icon={<FolderDown className="h-4 w-4" />}
                loading={downloading === 'all'}
                disabled={downloading != null}
                title="Chọn thư mục – lưu từng bài nộp [MaSV]_[HoTen]_[TenBai].zip và DanhSach.csv"
                onClick={() => void saveAll()}
              >
                Tải tất cả bài nộp
              </Button>
            )}
            {!readOnly && ws.status === 'DRAFT' && (
              <Button variant="primary" icon={<Play className="h-4 w-4 fill-current" />} onClick={() => setConfirm({ kind: 'start' })}>
                Phát đề
              </Button>
            )}
            {canExtend && (
              <Button icon={<AlarmClockPlus className="h-4 w-4" />} onClick={() => setExtendOpen(true)}>
                Gia hạn
              </Button>
            )}
            {!readOnly && ws.status === 'RUNNING' && (
              <Button
                variant={overdue ? 'danger' : 'primary'}
                icon={<Inbox className="h-4 w-4" />}
                className={cx(overdue && 'animate-attention ring-2 ring-crit/50 ring-offset-2 ring-offset-bg')}
                onClick={() => setConfirm({ kind: 'collect' })}
              >
                Thu bài
              </Button>
            )}
            {!readOnly && ws.status === 'COLLECTING' && (
              <>
                <Button
                  icon={<RotateCcw className="h-4 w-4" />}
                  disabled={missingOnline === 0}
                  title={missingOnline === 0 ? 'Không còn máy trực tuyến nào chưa nộp' : undefined}
                  onClick={() => setConfirm({ kind: 'recollect' })}
                >
                  Thu lại máy còn thiếu{missingOnline ? ` (${missingOnline})` : ''}
                </Button>
                <Button variant="danger" icon={<Square className="h-3.5 w-3.5 fill-current" />} onClick={() => setConfirm({ kind: 'close' })}>
                  Kết thúc
                </Button>
              </>
            )}
            {canDelete && (
              <Button variant="danger-outline" icon={<Trash2 className="h-4 w-4" />} onClick={() => setConfirm({ kind: 'delete' })}>
                Xóa
              </Button>
            )}
          </>
        }
      />

      {readOnly && <OversightCallout />}
      {ws.status === 'RUNNING' && overdue && (
        <Callout
          tone="crit"
          icon={<Clock />}
          className="mb-4"
          title={dl?.text}
          action={
            readOnly ? undefined : (
              <Button size="sm" variant="danger" icon={<Inbox className="h-3.5 w-3.5" />} onClick={() => setConfirm({ kind: 'collect' })}>
                Thu bài
              </Button>
            )
          }
        >
          Hết giờ không tự thu bài: các máy chỉ hiện “Đã hết giờ – chờ {tm.manager} thu bài” và {tm.user} vẫn sửa được. {readOnly ? `${tm.Manager} phụ trách cần bấm Thu bài để nhận bài làm.` : 'Bấm Thu bài để nhận bài làm.'}
        </Callout>
      )}

      <div className="grid grid-cols-2 gap-4 xl:grid-cols-4">
        <StatCard
          label={live ? 'Thời gian còn lại' : 'Thời gian làm bài'}
          icon={<Clock className="h-[18px] w-[18px]" />}
          tone={!live || !dl ? 'muted' : dl.overdue ? 'crit' : dl.remainingSec < 60 ? 'crit' : dl.remainingSec < 300 ? 'warn' : 'ok'}
          value={live && dl ? <span className={cx(dl.overdue && 'text-crit')}>{dl.overdue ? 'Đã hết giờ' : dl.text}</span> : `${ws.durationMinutes} phút`}
          hint={
            live && dl
              ? dl.overdue
                ? `Trễ ${dl.lateMinutes} phút so với hạn ${fmtTime(ws.deadlineAt).slice(0, 5)}`
                : `Hạn nộp ${fmtTime(ws.deadlineAt).slice(0, 5)} (giờ máy chủ)`
              : ws.status === 'DRAFT'
                ? 'Đếm ngược khi bấm Phát đề'
                : ws.closedAt
                  ? `Kết thúc lúc ${fmtTime(ws.closedAt).slice(0, 5)}`
                  : undefined
          }
        />
        <StatCard
          label="Đã nhận đề"
          icon={<Download className="h-[18px] w-[18px]" />}
          tone={ws.status === 'DRAFT' ? 'muted' : 'info'}
          value={ws.status === 'DRAFT' ? '—' : `${counts.received}/${counts.total}`}
          hint={ws.status === 'DRAFT' ? 'Chưa phát đề' : 'Máy đã tải và giải nén đề'}
        />
        <StatCard
          label="Đã nộp"
          icon={<CheckCircle2 className="h-[18px] w-[18px]" />}
          tone={counts.submitted ? 'ok' : 'muted'}
          value={ws.status === 'DRAFT' ? '—' : `${counts.submitted}/${counts.total}`}
          hint={ws.status === 'DRAFT' ? 'Chưa phát đề' : counts.missing ? `${counts.missing} máy chưa nộp` : counts.total ? 'Tất cả máy đã nộp' : undefined}
        />
        <StatCard
          label="Lỗi"
          icon={<XCircle className="h-[18px] w-[18px]" />}
          tone={counts.failed ? 'crit' : 'muted'}
          value={ws.status === 'DRAFT' ? '—' : counts.failed}
          hint={counts.failed ? 'Lỗi nhận đề / nộp lỗi – xem cột Trạng thái' : 'Không có lỗi'}
        />
      </div>

      <div className="card mt-6 overflow-hidden">
        {showGrading ? (
          <Tabs
            className="px-3"
            value={tab}
            onChange={setTab}
            items={[
              { key: 'machines', label: 'Từng máy', icon: <Monitor />, count: rows.length },
              {
                key: 'grading',
                label: 'Chấm điểm',
                icon: <ClipboardCheck />,
                count: grading.info?.config ? grading.grades?.summary.graded : undefined,
              },
              { key: 'similarity', label: 'Độ giống', icon: <ScanSearch /> },
            ]}
          />
        ) : (
          <div className="flex items-center justify-between gap-3 border-b border-line px-4 py-2.5">
            <h2 className="text-sm font-semibold">Từng máy</h2>
            <span className="text-xs text-muted">Cập nhật trực tiếp khi máy nhận đề / nộp bài</span>
          </div>
        )}
        {showGrading && tab === 'grading' ? (
          <GradingTab wsId={id} readOnly={readOnly} state={grading} submittedCount={counts.submitted} />
        ) : showGrading && tab === 'similarity' ? (
          <SimilarityTab wsId={id} readOnly={readOnly} simStamp={grading.simStamp} submittedCount={Math.max(counts.submitted, grading.grades?.rows.length ?? 0)} />
        ) : !rows.length ? (
          <Empty icon={<FolderKanban />} title="Phòng chưa có máy nào">
            Các máy của phòng sẽ hiện ở đây.
          </Empty>
        ) : (
          <div className="overflow-x-auto">
            <table className="table-base min-w-[1100px]">
              <thead>
                <tr>
                  <th className="w-32">Máy</th>
                  <th className="w-28">Kết nối</th>
                  <th className="w-40">Trạng thái</th>
                  <th className="w-32">{tm.UserCode}</th>
                  <th>Họ tên</th>
                  <th className="w-24">Nộp lúc</th>
                  <th className="w-20 text-right">Trễ</th>
                  <th className="w-36 text-right">Bài nộp</th>
                  {showScoreCol && <th className="w-28 text-right">Điểm</th>}
                  <th className="w-px text-right">
                    <span className="sr-only">Thao tác</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => {
                  const st = rowStateLabel(r.state);
                  const online = isOnline(r);
                  const late = lateMinutes(r.lateSeconds);
                  const submitted = r.state === 'SUBMITTED';
                  return (
                    <tr key={r.computerId}>
                      <td>
                        <Link to={`/computers/${r.computerId}`} className="text-sm font-medium text-ink transition hover:text-accent hover:underline" title="Mở chi tiết máy">
                          {r.computerName}
                        </Link>
                      </td>
                      <td>
                        <Badge size="sm" tone={online ? 'ok' : 'muted'} dot>
                          {online ? 'Trực tuyến' : 'Ngoại tuyến'}
                        </Badge>
                      </td>
                      <td>
                        <Badge
                          size="sm"
                          tone={st.tone}
                          title={r.state == null && ws.status !== 'DRAFT' ? 'Máy ngoại tuyến lúc phát đề – sẽ nhận đề khi kết nối lại' : r.detail ?? undefined}
                        >
                          {st.label}
                        </Badge>
                        {r.detail && (r.state === 'DOWNLOAD_FAILED' || r.state === 'SUBMIT_FAILED') && (
                          <div className="mt-0.5 max-w-[220px] truncate text-2xs text-crit" title={r.detail}>
                            {r.detail}
                          </div>
                        )}
                      </td>
                      <td className="font-mono text-xs">
                        {!r.studentCode || r.studentCode === 'UNKNOWN' ? <span className="font-sans text-muted">{submitted ? 'Không rõ' : '—'}</span> : r.studentCode}
                      </td>
                      <td className="font-medium">{r.studentName || <span className="font-normal text-muted">—</span>}</td>
                      <td className="num text-xs text-muted">{r.submittedAt ? fmtTime(r.submittedAt) : '—'}</td>
                      <td className={cx('num text-right', late ? 'font-semibold text-crit' : 'text-muted')}>{submitted ? (late ? `${late} phút` : 'Đúng hạn') : '—'}</td>
                      <td className="num whitespace-nowrap text-right text-xs text-muted">
                        {submitted ? `${r.fileCount ?? '?'} file · ${fmtBytes(r.fileSize)}` : '—'}
                      </td>
                      {showScoreCol && (
                        <td className="whitespace-nowrap text-right">
                          <ScoreCell g={cellGrade(gradeById.get(r.computerId), r.grade)} overridden={gradeById.get(r.computerId)?.overrideScore != null} onOpen={showGrading ? () => setTab('grading') : undefined} />
                        </td>
                      )}
                      <td className="whitespace-nowrap text-right">
                        <div className="inline-flex items-center gap-1.5">
                          {submitted && (
                            <Button
                              size="sm"
                              variant="ghost"
                              icon={<Download className="h-3.5 w-3.5" />}
                              loading={downloading === `row-${r.computerId}`}
                              disabled={downloading != null}
                              title={r.fileName ?? 'Tải bài nộp'}
                              onClick={() =>
                                void download(`row-${r.computerId}`, () => api.workspaceSubmission(id, r.computerId), r.fileName || `${safeName(r.computerName)}.zip`)
                              }
                            >
                              Tải
                            </Button>
                          )}
                          {!readOnly && ws.status === 'COLLECTING' && (
                            <Button
                              size="sm"
                              variant="outline"
                              icon={<RotateCcw className="h-3.5 w-3.5" />}
                              disabled={!online}
                              title={online ? 'Yêu cầu máy này nộp lại (bản mới thay bản cũ)' : 'Máy đang ngoại tuyến'}
                              onClick={() => setConfirm({ kind: 'recollectOne', row: r })}
                            >
                              Thu lại
                            </Button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <ConfirmDialog
        open={!!confirm}
        danger={confirm?.kind === 'close' || confirm?.kind === 'delete'}
        title={confirm ? CONFIRM_TITLE[confirm.kind] : ''}
        confirmText={confirm ? CONFIRM_OK[confirm.kind] : 'Xác nhận'}
        loading={busy}
        onCancel={() => setConfirm(null)}
        onConfirm={() => confirm && void run(confirm)}
      >
        {confirm?.kind === 'start' && (
          <>
            Gửi đề <b>{ws.title}</b> ({ws.durationMinutes} phút) tới mọi máy đang trực tuyến trong phòng. Mỗi máy tải đề về{' '}
            <span className="font-mono text-xs">Desktop\BaiTap\{ws.folderName}</span> và hiện đồng hồ đếm ngược. Máy ngoại tuyến sẽ nhận đề khi kết nối lại.
          </>
        )}
        {confirm?.kind === 'collect' && (
          <>
            Yêu cầu mọi máy trực tuyến chưa nộp nén thư mục bài làm và nộp về máy chủ{dl && !dl.overdue ? <> (còn {dl.text} trước hạn)</> : null}. Bài nộp sau hạn được ghi số phút
            trễ.
          </>
        )}
        {confirm?.kind === 'recollect' && <>Gửi lại yêu cầu nộp bài tới {missingOnline} máy trực tuyến chưa nộp hoặc nộp lỗi.</>}
        {confirm?.kind === 'recollectOne' && (
          <>
            Yêu cầu <b>{confirm.row.computerName}</b> nộp lại bài.{confirm.row.state === 'SUBMITTED' ? ' Bài nộp mới sẽ thay bài đã nộp trước đó.' : ''}
          </>
        )}
        {confirm?.kind === 'close' && (
          <>
            Kết thúc bài tập: các máy tắt đồng hồ và máy chủ không nhận thêm bài nộp.
            {counts.missing ? <> Còn <b>{counts.missing}</b> máy chưa nộp.</> : null} Không thể hoàn tác.
          </>
        )}
        {confirm?.kind === 'delete' && <>Xóa bài tập <b>{ws.title}</b> cùng file đề{ws.status === 'CLOSED' ? ' và toàn bộ bài nộp trên máy chủ' : ''}. Không thể hoàn tác.</>}
      </ConfirmDialog>

      <Modal
        open={extendOpen}
        onClose={() => !busy && setExtendOpen(false)}
        dismissable={!busy}
        title="Gia hạn bài tập"
        icon={<AlarmClockPlus />}
        subtitle={ws.title}
        footer={
          <>
            <Button onClick={() => setExtendOpen(false)} disabled={busy}>
              Hủy
            </Button>
            <Button variant="primary" loading={busy} onClick={() => void doExtend()}>
              Gia hạn +{extendMin} phút
            </Button>
          </>
        }
      >
        <p className="text-sm text-ink/85">Cộng thêm thời gian vào hạn nộp; đồng hồ trên các máy được cập nhật ngay.</p>
        <Segmented
          className="mt-3"
          label="Số phút gia hạn"
          value={extendMin}
          onChange={setExtendMin}
          items={WS_EXTEND_OPTIONS.map((m) => ({ key: String(m), label: `+${m} phút` }))}
        />
        {ws.deadlineAt && (
          <p className="num mt-3 text-xs text-muted">
            Hạn hiện tại {fmtTime(ws.deadlineAt).slice(0, 5)} → hạn mới {fmtTime(new Date(new Date(ws.deadlineAt).getTime() + Number(extendMin) * 60_000).toISOString()).slice(0, 5)}
          </p>
        )}
      </Modal>
    </Page>
  );
}

/** Ô "Điểm" của bảng Từng máy (v1.16): điểm cuối / trạng thái chấm. */
function ScoreCell({ g, overridden, onOpen }: { g: ReturnType<typeof cellGrade>; overridden: boolean; onOpen?: () => void }) {
  if (!g || (g.finalScore == null && !g.status)) return <span className="text-muted">—</span>;
  if (g.finalScore == null || isGradePending(g.status)) return <GradeStatusBadge status={g.status} />;
  return (
    <button
      type="button"
      onClick={onOpen}
      disabled={!onOpen}
      title={onOpen ? 'Xem ở tab Chấm điểm' : undefined}
      className={cx('num inline-flex items-center gap-1 text-sm font-semibold', TONE_TEXT[scoreTone(g.finalScore, g.maxScore)], onOpen && 'hover:underline')}
    >
      {fmtScoreOf(g.finalScore, g.maxScore)}
      {overridden && <Pencil className="h-3 w-3 text-muted" aria-label="Điểm sửa tay" />}
    </button>
  );
}

const CONFIRM_TITLE: Record<Confirm['kind'], string> = {
  start: 'Phát đề bài tập?',
  collect: 'Thu bài?',
  recollect: 'Thu lại máy còn thiếu?',
  recollectOne: 'Thu lại máy này?',
  close: 'Kết thúc bài tập?',
  delete: 'Xóa bài tập?',
};
const CONFIRM_OK: Record<Confirm['kind'], string> = {
  start: 'Phát đề',
  collect: 'Thu bài',
  recollect: 'Thu lại',
  recollectOne: 'Thu lại',
  close: 'Kết thúc',
  delete: 'Xóa',
};

function Back() {
  const admin = useOversight();
  return (
    <Link to={listPathFor('workspaces', admin)} className="inline-flex items-center gap-1.5 text-xs font-medium text-muted transition hover:text-accent">
      <ArrowLeft className="h-3.5 w-3.5" /> Danh sách bài tập
    </Link>
  );
}
