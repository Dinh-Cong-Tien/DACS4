import { ChevronRight, ClipboardList, Play, Plus, RefreshCw, Square } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api } from '../api/endpoints';
import { errorMessage } from '../api/http';
import { realtime } from '../api/realtime';
import type { ExamSummary } from '../api/types';
import { CreateExamModal } from '../components/CreateExamModal';
import { ExamStatusPill } from '../components/StatusPill';
import { Badge, Button, Card, ConfirmDialog, Empty, ErrorState, Loading, Page, PageHeader, Spinner, cx, toast } from '../components/ui';
import { useExamWatch } from '../hooks/useRoomFeed';
import { fmtDateTime, fmtTime } from '../lib/format';
import { useComputers } from '../store/computerStore';
import { useTerms } from '../store/termsStore';

/** "15/11/2026 14:06 → 14:26" (cùng ngày chỉ ghi giờ kết thúc); chưa bắt đầu → "—". */
function fmtSpan(start: string | null, end: string | null): string {
  if (!start) return '—';
  const s = fmtDateTime(start);
  if (!end) return s;
  const e = fmtDateTime(end);
  return `${s} → ${start.slice(0, 10) === end.slice(0, 10) ? fmtTime(end).slice(0, 5) : e}`;
}

export default function Exams() {
  const tm = useTerms();
  const navigate = useNavigate();
  const roomId = useComputers((s) => s.roomId);
  const room = useComputers((s) => s.rooms.find((r) => r.id === s.roomId));
  const activeStatus = useExamWatch((s) => s.exam?.status);
  const [list, setList] = useState<ExamSummary[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [loading, setLoading] = useState(false);
  const [confirm, setConfirm] = useState<{ exam: ExamSummary; action: 'start' | 'end' } | null>(null);
  const [acting, setActing] = useState(false);

  // Chỉ kết quả của request mới nhất được ghi (đổi phòng giữa chừng → bỏ danh sách của phòng cũ).
  const seq = useRef(0);
  const load = useCallback(async () => {
    if (roomId == null) return;
    const my = ++seq.current;
    setLoading(true);
    try {
      const l = await api.exams(roomId);
      if (my !== seq.current) return;
      setList(l);
      setError(null);
    } catch (e) {
      if (my === seq.current) setError(errorMessage(e));
    } finally {
      if (my === seq.current) setLoading(false);
    }
  }, [roomId]);

  useEffect(() => {
    seq.current++;
    setList(null);
    setError(null);
    return realtime.onConnected(load);
  }, [load]);
  useEffect(() => {
    if (!realtime.isConnected) void load();
  }, [load]);
  // Ca đang diễn ra đổi trạng thái → làm mới danh sách.
  useEffect(() => {
    if (list) void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeStatus]);

  // Bắt đầu / Kết thúc ngay trên danh sách (docs/06 Mục 4) – cùng hành vi với trang chi tiết.
  const runAction = async () => {
    if (!confirm) return;
    const { exam, action } = confirm;
    setActing(true);
    try {
      if (action === 'start') {
        const r = await api.startExam(exam.id);
        toast('success', `Đã bắt đầu "${exam.title}"`, `Gửi đề tới ${r.dispatched} máy` + (r.skippedOffline.length ? ` · ${r.skippedOffline.length} máy ngoại tuyến sẽ nhận đề khi kết nối lại` : ''));
      } else {
        await api.endExam(exam.id);
        toast('info', `Đang kết thúc "${exam.title}"`, 'Các máy chưa nộp sẽ tự nộp trong 10 giây');
      }
      setConfirm(null);
      useExamWatch.getState().refresh();
      void load();
    } catch (e) {
      toast('error', action === 'start' ? `Không bắt đầu được ${tm.exam}` : `Không kết thúc được ${tm.exam}`, errorMessage(e));
    } finally {
      setActing(false);
    }
  };
  const running = list?.some((e) => e.status === 'ACTIVE' || e.status === 'ENDING') ?? false;

  const counts = {
    total: list?.length ?? 0,
    draft: list?.filter((e) => e.status === 'DRAFT').length ?? 0,
    finished: list?.filter((e) => e.status === 'FINISHED').length ?? 0,
  };

  return (
    <Page>
      <PageHeader
        title={tm.Exam}
        subtitle={`${room?.roomName ?? '—'} · Mỗi phòng chỉ diễn ra một ${tm.exam} tại một thời điểm. Đáp án không bao giờ gửi xuống máy ${tm.user}.`}
        meta={
          list && (
            <>
              <Badge tone="muted" size="sm">
                <span className="num">{counts.total}</span> {tm.exam}
                {counts.total > 0 && (
                  <>
                    {' '}
                    · <span className="num">{counts.draft}</span> chưa bắt đầu · <span className="num">{counts.finished}</span> đã kết thúc
                  </>
                )}
              </Badge>
              {running && (
                <Badge tone="ok" size="sm" dot pulse>
                  Đang có {tm.exam} diễn ra
                </Badge>
              )}
            </>
          )
        }
        actions={
          <>
            <Button icon={<RefreshCw className={cx('h-4 w-4', loading && 'animate-spin')} />} onClick={load} disabled={loading}>
              Làm mới
            </Button>
            <Button variant="primary" icon={<Plus className="h-4 w-4" />} onClick={() => setCreating(true)} disabled={roomId == null} title={roomId == null ? 'Chọn phòng máy trước' : undefined}>
              Tạo {tm.exam}
            </Button>
          </>
        }
      />

      <Card title={`Danh sách ${tm.exam}`} subtitle="Bấm vào một dòng để mở bảng theo dõi và kết quả" icon={<ClipboardList className="h-4 w-4" />} bodyClassName="p-0">
        {error && !list ? (
          <ErrorState title={`Không tải được danh sách ${tm.exam}`} message={error} onRetry={() => void load()} />
        ) : !list ? (
          <Loading />
        ) : !list.length ? (
          <Empty
            icon={<ClipboardList />}
            title={`Chưa có ${tm.exam} nào`}
            action={
              <Button variant="primary" size="sm" icon={<Plus className="h-3.5 w-3.5" />} onClick={() => setCreating(true)}>
                Tạo {tm.exam}
              </Button>
            }
          >
            Tạo {tm.exam} mới theo ma trận từ ngân hàng câu hỏi, hoặc từ file đề JSON (hoặc dùng đề mẫu), sau đó bấm “Bắt đầu” để gửi đề tới các máy trong phòng.
          </Empty>
        ) : (
          <div className="overflow-x-auto">
            <table className="table-base min-w-[820px]">
              <thead>
                <tr>
                  <th className="w-14 text-right">Mã</th>
                  <th className="min-w-[260px]">Tiêu đề</th>
                  <th className="w-32">Trạng thái</th>
                  <th className="w-24 text-right">Thời lượng</th>
                  <th>Thời gian diễn ra</th>
                  <th className="w-20 text-right">Bài nộp</th>
                  <th className="w-px text-right">
                    <span className="sr-only">Thao tác</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {list.map((e) => (
                  <tr key={e.id} className="group cursor-pointer" onClick={() => navigate(`/exams/${e.id}`)} title="Mở bảng theo dõi và kết quả">
                    <td className="num text-right text-xs text-muted">#{e.id}</td>
                    <td>
                      <span className="font-semibold text-ink transition group-hover:text-accent">{e.title}</span>
                      {e.mode === 'VARIANTS' && (
                        <Badge size="sm" tone="accent" className="ml-2">
                          {e.variantCount ?? ''} mã đề
                        </Badge>
                      )}
                      {e.mode === 'PER_MACHINE' && (
                        <Badge size="sm" tone="info" className="ml-2">
                          Ma trận đề
                        </Badge>
                      )}
                    </td>
                    <td>
                      <ExamStatusPill status={e.status} />
                    </td>
                    <td className="num whitespace-nowrap text-right text-ink/85">{e.durationMinutes} phút</td>
                    <td className="num whitespace-nowrap text-xs text-muted">{fmtSpan(e.startedAt, e.endedAt)}</td>
                    <td className={cx('num text-right', e.status === 'DRAFT' || !e.submissionCount ? 'text-muted' : 'font-semibold')}>
                      {e.status === 'DRAFT' ? '—' : e.submissionCount}
                    </td>
                    <td className="whitespace-nowrap text-right" onClick={(ev) => ev.stopPropagation()}>
                      {e.status === 'DRAFT' && (
                        <Button
                          size="sm"
                          variant="primary"
                          icon={<Play className="h-3 w-3 fill-current" />}
                          disabled={running}
                          title={running ? `Phòng đang có ${tm.exam} khác diễn ra – kết thúc ${tm.exam} đó trước` : 'Gửi đề tới các máy trong phòng'}
                          onClick={() => setConfirm({ exam: e, action: 'start' })}
                        >
                          Bắt đầu
                        </Button>
                      )}
                      {e.status === 'ACTIVE' && (
                        <Button size="sm" variant="danger-outline" icon={<Square className="h-3 w-3 fill-current" />} onClick={() => setConfirm({ exam: e, action: 'end' })}>
                          Kết thúc
                        </Button>
                      )}
                      {e.status === 'ENDING' && (
                        <span className="inline-flex items-center gap-1.5 text-xs text-warn">
                          <Spinner className="h-3.5 w-3.5" /> Đang thu bài
                        </span>
                      )}
                      {e.status === 'FINISHED' && (
                        <span className="inline-flex items-center text-muted transition group-hover:translate-x-0.5 group-hover:text-accent">
                          <span className="sr-only">Xem kết quả</span>
                          <ChevronRight className="h-4 w-4" />
                        </span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <ConfirmDialog
        open={!!confirm}
        danger={confirm?.action === 'end'}
        title={confirm?.action === 'start' ? `Bắt đầu ${tm.exam}?` : `Kết thúc ${tm.exam} sớm?`}
        confirmText={confirm?.action === 'start' ? 'Bắt đầu' : 'Kết thúc'}
        loading={acting}
        onCancel={() => setConfirm(null)}
        onConfirm={runAction}
      >
        {confirm?.action === 'start' ? (
          <>
            Gửi đề <b>{confirm.exam.title}</b> ({confirm.exam.durationMinutes} phút) tới mọi máy đang trực tuyến trong {room?.roomName}. Các máy
            chuyển sang chế độ thi toàn màn hình và bị chặn Alt+Tab, phím Windows.
          </>
        ) : (
          <>
            Kết thúc <b>{confirm?.exam.title}</b> ngay bây giờ. Máy chưa nộp sẽ tự nộp bài đang làm trong 10 giây và vẫn được chấm điểm.
          </>
        )}
      </ConfirmDialog>

      {roomId != null && (
        <CreateExamModal
          open={creating}
          roomId={roomId}
          roomName={room?.roomName ?? ''}
          onClose={() => setCreating(false)}
          onCreated={(id) => {
            setCreating(false);
            navigate(`/exams/${id}`);
          }}
        />
      )}
    </Page>
  );
}
