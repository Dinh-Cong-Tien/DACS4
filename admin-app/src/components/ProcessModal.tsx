import { ArrowDown, ListTree, Lock, RefreshCw, Search } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { api } from '../api/endpoints';
import { apiError } from '../api/http';
import type { Computer, ProcessInfo } from '../api/types';
import { fmtTime, isoNow } from '../lib/format';
import { cpuTone, filterProcesses, processTotals, sortProcesses, type ProcessSort } from '../lib/processes';
import { isAdmin, useAuth } from '../store/authStore';
import { useTerms } from '../store/termsStore';
import { Button, ConfirmDialog, Empty, ErrorState, Modal, Spinner, Toggle, cx, toast } from './ui';

const KILL_ERR: Record<string, string> = {
  PROTECTED_PROCESS: 'Tiến trình hệ thống được bảo vệ, không thể tắt.',
  ACCESS_DENIED: 'Không đủ quyền – tiến trình chạy với quyền quản trị.',
  NOT_FOUND: 'Tiến trình đã kết thúc trước đó.',
};

export function ProcessModal({ computer, onClose }: { computer: Computer | null; onClose: () => void }) {
  const tm = useTerms();
  const admin = isAdmin(useAuth((s) => s.user));
  const [rows, setRows] = useState<ProcessInfo[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fetchedAt, setFetchedAt] = useState<string | null>(null);
  const [filter, setFilter] = useState('');
  const [killTarget, setKillTarget] = useState<ProcessInfo | null>(null);
  const [killing, setKilling] = useState(false);
  // v1.7: sắp xếp + tự làm mới 5 s (mỗi lần Agent đo CPU 0,5 s nên không dày hơn)
  const [sort, setSort] = useState<ProcessSort>('memory');
  const [auto, setAuto] = useState(false);

  // Mỗi lần đổi máy / làm mới tăng reqId → kết quả của request cũ (máy trước) bị bỏ qua.
  const reqId = useRef(0);
  const load = useCallback(async () => {
    if (!computer) return;
    const my = ++reqId.current;
    setLoading(true);
    setError(null);
    try {
      const list = await api.processes(computer.id);
      if (my !== reqId.current) return;
      setRows(list);
      setFetchedAt(isoNow());
    } catch (e) {
      if (my !== reqId.current) return;
      const a = apiError(e);
      setError(
        a.error === 'AGENT_TIMEOUT'
          ? 'Máy trạm không phản hồi trong 5 giây. Thử lại sau.'
          : a.error === 'COMPUTER_OFFLINE'
            ? `${computer.computerName} đang ngoại tuyến.`
            : a.message,
      );
    } finally {
      if (my === reqId.current) setLoading(false);
    }
  }, [computer]);

  useEffect(() => {
    reqId.current++; // vô hiệu hóa request của máy trước (kể cả khi đóng modal)
    setRows([]);
    setFilter('');
    setFetchedAt(null);
    setError(null);
    setLoading(false);
    setKillTarget(null);
    if (computer) void load();
  }, [computer, load]);

  useEffect(() => {
    if (!auto || !computer || killTarget) return;
    const t = setInterval(() => {
      if (document.visibilityState === 'visible' && !loading) void load();
    }, 5000);
    return () => clearInterval(t);
  }, [auto, computer, killTarget, loading, load]);

  const visible = useMemo(() => sortProcesses(filterProcesses(rows, filter), sort), [rows, filter, sort]);
  const totals = processTotals(rows);
  const totalMb = totals.memoryMb;
  const maxMb = Math.max(1, ...rows.map((r) => r.memoryMb));
  const fmtMem = (mb: number) => (mb >= 1024 ? `${(mb / 1024).toLocaleString('vi-VN', { maximumFractionDigits: 1 })} GB` : `${mb.toLocaleString('vi-VN', { maximumFractionDigits: 0 })} MB`);

  const kill = async () => {
    if (!computer || !killTarget) return;
    setKilling(true);
    try {
      const r = await api.killProcess(computer.id, killTarget.pid);
      if (r.success) {
        toast('success', `Đã tắt ${killTarget.processName}`, `PID ${killTarget.pid} trên ${computer.computerName}`);
        setRows((rs) => rs.filter((x) => x.pid !== killTarget.pid));
      } else {
        toast('error', `Không tắt được ${killTarget.processName}`, KILL_ERR[r.message ?? ''] ?? r.message);
      }
    } catch (e) {
      toast('error', 'Tắt tiến trình thất bại', apiError(e).message);
    } finally {
      setKilling(false);
      setKillTarget(null);
    }
  };

  return (
    <Modal
      open={!!computer}
      onClose={onClose}
      width="max-w-2xl"
      icon={<ListTree />}
      title={
        <span>
          Tiến trình · <span className="font-mono">{computer?.computerName}</span>
        </span>
      }
      subtitle={
        error && !fetchedAt
          ? 'Chưa lấy được danh sách tiến trình'
          : fetchedAt
            ? rows.length
              ? `${rows.length} tiến trình nặng nhất · RAM ${fmtMem(totalMb)}${totals.hasCpu ? ` · CPU ${totals.cpuPercent}%` : ''} · cập nhật lúc ${fmtTime(fetchedAt)}`
              : `Cập nhật lúc ${fmtTime(fetchedAt)}`
            : 'Đang lấy danh sách từ máy trạm...'
      }
    >
      <div className="mb-3 flex items-center gap-2">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted" />
          <input
            className="field pl-9"
            placeholder="Lọc theo tên, cửa sổ hoặc PID"
            aria-label="Lọc tiến trình"
            value={filter}
            disabled={!rows.length}
            onChange={(e) => setFilter(e.target.value)}
          />
        </div>
        <Toggle checked={auto} onChange={setAuto} label="Tự làm mới mỗi 5 giây">
          <span className="whitespace-nowrap text-xs text-muted">Tự làm mới</span>
        </Toggle>
        <Button icon={<RefreshCw className={cx('h-3.5 w-3.5', loading && 'animate-spin')} />} onClick={load} disabled={loading} title={loading ? 'Đang chờ máy trạm phản hồi' : 'Lấy lại danh sách tiến trình'}>
          Làm mới
        </Button>
      </div>

      <div className="h-[420px] overflow-auto rounded-xl border border-line">
        {error ? (
          <ErrorState title="Không lấy được danh sách tiến trình" message={error} onRetry={() => void load()} className="h-full" />
        ) : loading && !rows.length ? (
          <div className="flex h-full items-center justify-center gap-2 text-sm text-muted">
            <Spinner /> Đang chờ máy trạm phản hồi...
          </div>
        ) : !rows.length ? (
          <div className="grid h-full place-items-center">
            <Empty icon={<ListTree />} title="Không nhận được tiến trình nào">
              Máy trạm chưa gửi danh sách tiến trình. Bấm “Làm mới” để thử lại.
            </Empty>
          </div>
        ) : (
          <table className="table-base">
            <thead>
              <tr>
                <th className="w-20 text-right">PID</th>
                <th>
                  <SortHead active={sort === 'name'} onClick={() => setSort('name')}>
                    Tên tiến trình
                  </SortHead>
                </th>
                {totals.hasCpu && (
                  <th className="w-[84px] text-right">
                    <SortHead active={sort === 'cpu'} onClick={() => setSort('cpu')}>
                      CPU
                    </SortHead>
                  </th>
                )}
                <th className="w-[180px]">
                  <SortHead active={sort === 'memory'} onClick={() => setSort('memory')}>
                    Bộ nhớ
                  </SortHead>
                </th>
                {admin && <th className="w-24" />}
              </tr>
            </thead>
            <tbody>
              {visible.map((p) => (
                <tr key={p.pid}>
                  <td className="tnum text-right font-mono text-xs text-muted">{p.pid}</td>
                  <td className="max-w-0">
                    <div className="flex items-center gap-1.5 font-mono text-[13px]">
                      {p.isProtected && <Lock className="h-3 w-3 shrink-0 text-muted" aria-label="Được bảo vệ" />}
                      <span className="truncate">{p.processName}</span>
                    </div>
                    {p.windowTitle && (
                      <div className="truncate text-2xs text-muted" title={p.windowTitle}>
                        {p.windowTitle}
                      </div>
                    )}
                  </td>
                  {totals.hasCpu && (
                    <td className={cx('tnum text-right text-xs', cpuTone(p.cpuPercent) === 'crit' ? 'font-semibold text-crit' : cpuTone(p.cpuPercent) === 'warn' ? 'text-warn' : 'text-muted')}>
                      {p.cpuPercent == null ? '—' : `${p.cpuPercent.toLocaleString('vi-VN', { maximumFractionDigits: 1 })}%`}
                    </td>
                  )}
                  <td>
                    <div className="flex items-center gap-2">
                      <div className="h-1.5 w-20 overflow-hidden rounded-full bg-line/60">
                        <div className="h-full rounded-full bg-accent" style={{ width: `${(p.memoryMb / maxMb) * 100}%` }} />
                      </div>
                      <span className="tnum text-xs">{fmtMem(p.memoryMb)}</span>
                    </div>
                  </td>
                  {admin && (
                    <td className="text-right">
                      <Button
                        size="xs"
                        variant="ghost"
                        className="text-crit hover:bg-crit/10 hover:text-crit"
                        disabled={p.isProtected}
                        onClick={() => setKillTarget(p)}
                        title={p.isProtected ? 'Tiến trình hệ thống / bộ gõ được bảo vệ – không thể kết thúc' : `Kết thúc ${p.processName}`}
                      >
                        Kết thúc
                      </Button>
                    </td>
                  )}
                </tr>
              ))}
              {!visible.length && !loading && (
                <tr>
                  <td colSpan={(admin ? 4 : 3) + (totals.hasCpu ? 1 : 0)} className="py-8 text-center text-muted">
                    Không có tiến trình khớp “{filter.trim()}”.{' '}
                    <button type="button" className="link" onClick={() => setFilter('')}>
                      Xóa bộ lọc
                    </button>
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        )}
      </div>
      {!admin && <p className="mt-2 text-2xs text-muted">Chỉ quản trị viên được kết thúc tiến trình trên máy {tm.user}.</p>}

      <ConfirmDialog
        open={!!killTarget}
        title="Kết thúc tiến trình?"
        confirmText="Kết thúc"
        danger
        loading={killing}
        onCancel={() => setKillTarget(null)}
        onConfirm={kill}
      >
        <span className="font-mono text-ink">{killTarget?.processName}</span> (PID {killTarget?.pid}) trên{' '}
        <span className="font-mono text-ink">{computer?.computerName}</span> sẽ bị tắt cùng các tiến trình con. Dữ liệu chưa lưu sẽ mất.
      </ConfirmDialog>
    </Modal>
  );
}

/** Tiêu đề cột bấm để sắp xếp (mũi tên ở cột đang sắp). */
function SortHead({ active, onClick, children }: { active: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button type="button" onClick={onClick} className={cx('inline-flex items-center gap-1 transition hover:text-ink', active && 'text-accent')} title="Sắp xếp theo cột này">
      {children}
      {active && <ArrowDown className="h-3 w-3" />}
    </button>
  );
}
