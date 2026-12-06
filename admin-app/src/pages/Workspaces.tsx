import { ChevronRight, FolderKanban, Plus, RefreshCw } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api } from '../api/endpoints';
import { errorMessage } from '../api/http';
import { realtime } from '../api/realtime';
import type { WorkspaceSummary } from '../api/types';
import { CreateWorkspaceModal } from '../components/CreateWorkspaceModal';
import { Badge, Button, Card, Empty, ErrorState, Loading, Page, PageHeader, cx } from '../components/ui';
import { fmtDateTime, fmtTime } from '../lib/format';
import { fmtBytes, WS_STATUS_LABEL, WS_STATUS_TONE } from '../lib/workspace';
import { useComputers } from '../store/computerStore';
import { useTerms } from '../store/termsStore';

export function WorkspaceStatusPill({ status, size = 'sm' }: { status: WorkspaceSummary['status']; size?: 'sm' | 'md' }) {
  return (
    <Badge tone={WS_STATUS_TONE[status]} dot={status !== 'DRAFT'} pulse={status === 'RUNNING' || status === 'COLLECTING'} size={size}>
      {WS_STATUS_LABEL[status]}
    </Badge>
  );
}

/** "Bài tập" (docs/06 Mục 8): danh sách bài tập thực hành của phòng đang chọn + tạo bài tập mới. */
export default function Workspaces() {
  const tm = useTerms();
  const navigate = useNavigate();
  const roomId = useComputers((s) => s.roomId);
  const room = useComputers((s) => s.rooms.find((r) => r.id === s.roomId));
  const [list, setList] = useState<WorkspaceSummary[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [creating, setCreating] = useState(false);

  // Chỉ kết quả của request mới nhất được ghi (đổi phòng giữa chừng → bỏ danh sách của phòng cũ).
  const seq = useRef(0);
  const load = useCallback(async () => {
    if (roomId == null) return;
    const my = ++seq.current;
    setLoading(true);
    try {
      const l = await api.workspaces(roomId);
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

  const active = list?.find((w) => w.status === 'RUNNING' || w.status === 'COLLECTING');

  return (
    <Page>
      <PageHeader
        title="Bài tập"
        subtitle={`${room?.roomName ?? '—'} · Phát thư mục đề xuống mọi máy, hết giờ bấm Thu bài để nhận bài làm của từng ${tm.user}. Mỗi phòng chỉ chạy một bài tập tại một thời điểm.`}
        meta={
          list && (
            <>
              <Badge tone="muted" size="sm">
                <span className="num">{list.length}</span> bài tập
              </Badge>
              {active && (
                <Badge tone="ok" size="sm" dot pulse>
                  Đang chạy: {active.title}
                </Badge>
              )}
            </>
          )
        }
        actions={
          <>
            <Button icon={<RefreshCw className={cx('h-4 w-4', loading && 'animate-spin')} />} onClick={() => void load()} disabled={loading}>
              Làm mới
            </Button>
            <Button variant="primary" icon={<Plus className="h-4 w-4" />} onClick={() => setCreating(true)} disabled={roomId == null} title={roomId == null ? 'Chọn phòng máy trước' : undefined}>
              Tạo bài tập
            </Button>
          </>
        }
      />

      <Card title="Danh sách bài tập" subtitle="Bấm vào một dòng để phát đề, theo dõi và thu bài" icon={<FolderKanban className="h-4 w-4" />} bodyClassName="p-0">
        {error && !list ? (
          <ErrorState title="Không tải được danh sách bài tập" message={error} onRetry={() => void load()} />
        ) : !list ? (
          <Loading />
        ) : !list.length ? (
          <Empty
            icon={<FolderKanban />}
            title="Chưa có bài tập nào"
            action={
              <Button variant="primary" size="sm" icon={<Plus className="h-3.5 w-3.5" />} onClick={() => setCreating(true)}>
                Tạo bài tập
              </Button>
            }
          >
            Chọn thư mục (hoặc file .zip) chứa đề trên máy này, đặt thời gian làm bài rồi bấm “Phát đề” để gửi tới các máy trong phòng.
          </Empty>
        ) : (
          <div className="overflow-x-auto">
            <table className="table-base min-w-[900px]">
              <thead>
                <tr>
                  <th className="w-14 text-right">Mã</th>
                  <th className="min-w-[240px]">Tên bài</th>
                  <th className="w-32">Trạng thái</th>
                  <th className="w-24 text-right">Thời gian</th>
                  <th className="w-36 text-right">File đề</th>
                  <th>Phát lúc → hạn nộp</th>
                  <th className="w-24 text-right">Đã nộp</th>
                  <th className="w-px">
                    <span className="sr-only">Mở</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {list.map((w) => (
                  <tr key={w.id} className="group cursor-pointer" onClick={() => navigate(`/workspaces/${w.id}`)} title="Mở bài tập">
                    <td className="num text-right text-xs text-muted">#{w.id}</td>
                    <td>
                      <span className="font-semibold text-ink transition group-hover:text-accent">{w.title}</span>
                      {w.gradingEnabled && (
                        <Badge size="sm" tone="info" className="ml-2" title="Bài nộp được chấm tự động (Java)">
                          Chấm tự động
                        </Badge>
                      )}
                    </td>
                    <td>
                      <WorkspaceStatusPill status={w.status} />
                    </td>
                    <td className="num whitespace-nowrap text-right text-ink/85">{w.durationMinutes} phút</td>
                    <td className="num whitespace-nowrap text-right text-xs text-muted">
                      {w.fileCount != null ? `${w.fileCount} file · ` : ''}
                      {fmtBytes(w.fileSize)}
                    </td>
                    <td className="num whitespace-nowrap text-xs text-muted">
                      {w.startedAt ? `${fmtDateTime(w.startedAt)} → ${w.deadlineAt ? fmtTime(w.deadlineAt).slice(0, 5) : '—'}` : '—'}
                    </td>
                    <td className={cx('num text-right', w.status === 'DRAFT' || !w.counts?.submitted ? 'text-muted' : 'font-semibold')}>
                      {w.status === 'DRAFT' ? '—' : `${w.counts?.submitted ?? 0}/${w.counts?.total ?? 0}`}
                    </td>
                    <td className="text-right">
                      <ChevronRight className="h-4 w-4 text-muted transition group-hover:translate-x-0.5 group-hover:text-accent" />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      {roomId != null && (
        <CreateWorkspaceModal
          open={creating}
          roomId={roomId}
          roomName={room?.roomName ?? ''}
          onClose={() => setCreating(false)}
          onCreated={(id) => {
            setCreating(false);
            navigate(`/workspaces/${id}`);
          }}
        />
      )}
    </Page>
  );
}
