// Trang "Lịch sử lệnh" (v1.3, docs/06 Mục 6.8): GET /commands/history – giảng viên thấy lệnh của mình,
// quản trị viên thấy tất cả. Lọc theo loại lệnh, máy; tự làm mới.
import { AlertTriangle, History, RefreshCw, Search, X } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { api } from '../api/endpoints';
import { errorMessage } from '../api/http';
import { realtime } from '../api/realtime';
import type { CommandHistoryEntry } from '../api/types';
import { CommandHistoryTable } from '../components/CommandHistoryTable';
import { Button, Callout, Empty, ErrorState, Loading, Page, PageHeader, Toggle, cx } from '../components/ui';
import { AUDIT_ACTION_LABEL, COMMAND_ACTIONS, fmtTime } from '../lib/format';
import { createLatest } from '../lib/latest';
import { isAdmin, useAuth } from '../store/authStore';
import { useComputers } from '../store/computerStore';
import { useTerms } from '../store/termsStore';
import { matchesText } from '../lib/textSearch';
import { afterHead, afterMore, appendPage, mergeHead, nextPage, type PageState } from '../lib/paging';

const AUTO_MS = 15_000;

export default function CommandHistory() {
  const tm = useTerms();
  const admin = isAdmin(useAuth((s) => s.user));
  const storeComputers = useComputers((s) => s.computers);
  const [rows, setRows] = useState<CommandHistoryEntry[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [action, setAction] = useState('');
  const [operator, setOperator] = useState('');
  const [computerId, setComputerId] = useState<number | ''>('');
  const [q, setQ] = useState('');
  const [limit, setLimit] = useState(100);
  const [paging, setPaging] = useState<PageState | null>(null);
  // Tăng khi đổi bộ lọc → bỏ kết quả "Tải thêm" của bộ lọc cũ còn đang chờ
  const gen = useRef(0);
  const [moreBusy, setMoreBusy] = useState(false);
  const [auto, setAuto] = useState(true);
  const [updatedAt, setUpdatedAt] = useState<number | null>(null);

  // Đổi máy / số bản ghi trong lúc tự làm mới đang chạy → chỉ nhận phản hồi của request mới nhất.
  const latest = useMemo(createLatest, []);
  useEffect(() => latest.cancel, [latest]);
  const load = useCallback(() => {
    setLoading(true);
    return latest.run(
      () => api.commandHistory({ computerId: computerId === '' ? undefined : computerId, limit }),
      (l) => {
        // FT-12: tự làm mới chỉ thay trang đầu, giữ các trang cũ đã "Tải thêm"
        setRows((p) => mergeHead(l, p, limit));
        setPaging((s) => afterHead(s, l.length, limit));
        setUpdatedAt(Date.now());
        setError(null);
        setLoading(false);
      },
      (e) => {
        setError(errorMessage(e));
        setLoading(false);
      },
    );
  }, [computerId, limit, latest]);

  useEffect(() => {
    const off = realtime.onConnected(() => void load());
    if (!realtime.isConnected) void load();
    return off;
  }, [load]);

  useEffect(() => {
    if (!auto) return;
    const t = setInterval(() => {
      if (document.visibilityState !== 'hidden') void load();
    }, AUTO_MS);
    return () => clearInterval(t);
  }, [auto, load]);

  // Đổi máy / số bản ghi → bỏ các trang đã tải của bộ lọc cũ
  useEffect(() => {
    gen.current++;
    setRows(null);
    setPaging(null);
  }, [computerId, limit]);
  // FT-12: tải trang cũ hơn
  const more = rows ? nextPage(paging) : null;
  const loadMore = async () => {
    if (more == null || moreBusy) return;
    const my = gen.current;
    setMoreBusy(true);
    try {
      const l = await api.commandHistory({ computerId: computerId === '' ? undefined : computerId, limit, page: more });
      if (my !== gen.current) return;
      setRows((p) => appendPage(p ?? [], l));
      setPaging((s) => afterMore(s ?? { pages: 1, done: false }, l.length, limit));
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setMoreBusy(false);
    }
  };

  // Danh sách máy để lọc: máy của phòng đang xem + máy xuất hiện trong lịch sử.
  const computerOptions = useMemo(() => {
    const m = new Map<number, string>();
    for (const c of Object.values(storeComputers)) m.set(c.id, c.computerName);
    for (const r of rows ?? []) if (r.targetComputerId != null && r.targetComputerName) m.set(r.targetComputerId, r.targetComputerName);
    return [...m.entries()].sort((a, b) => a[1].localeCompare(b[1], 'vi', { numeric: true }));
  }, [storeComputers, rows]);

  const operatorOptions = useMemo(() => {
    if (!admin) return [];
    return [...new Set((rows ?? []).map((r) => r.username).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'vi'));
  }, [admin, rows]);

  const visible = useMemo(() => {
    return (rows ?? []).filter(
      (r) =>
        (!action || r.action === action) &&
        (!operator || r.username === operator) &&
        matchesText(q, [r.username, r.targetComputerName, r.details]),
    );
  }, [rows, action, operator, q]);

  const filtered = !!action || !!operator || computerId !== '' || !!q.trim();
  const clearFilters = () => {
    setAction('');
    setOperator('');
    if (computerId !== '') {
      setRows(null);
      setComputerId('');
    }
    setQ('');
  };

  return (
    <Page>
      <PageHeader
        title="Lịch sử lệnh"
        subtitle={
          admin
            ? `Mọi lệnh gửi tới máy trạm của tất cả tài khoản: khóa, tin nhắn, bật/tắt máy, điều khiển, ${tm.exam}...`
            : `Các lệnh bạn đã gửi tới máy trạm: khóa, tin nhắn, bật/tắt máy, điều khiển, ${tm.exam}...`
        }
        actions={
          <>
            <Toggle checked={auto} onChange={setAuto}>
              Tự làm mới mỗi 15 giây
            </Toggle>
            <Button icon={<RefreshCw className={cx('h-4 w-4', loading && 'animate-spin')} />} onClick={() => void load()} disabled={loading}>
              Làm mới
            </Button>
          </>
        }
      />

      <div className="card overflow-hidden">
        <div className="flex flex-wrap items-center gap-3 border-b border-line p-4">
          <div className="relative w-full sm:w-72">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted" />
            <input
              className="field pl-9 pr-8"
              placeholder="Tìm tài khoản, máy, chi tiết..."
              aria-label="Tìm trong lịch sử lệnh"
              value={q}
              onChange={(e) => setQ(e.target.value)}
              onKeyDown={(e) => e.key === 'Escape' && setQ('')}
            />
            {q && (
              <button
                type="button"
                onClick={() => setQ('')}
                className="absolute right-2 top-1/2 grid h-6 w-6 -translate-y-1/2 place-items-center rounded-md text-muted hover:bg-surface3 hover:text-ink"
                aria-label="Xóa từ khóa"
                title="Xóa từ khóa"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
          <select className="field w-52" value={action} onChange={(e) => setAction(e.target.value)} aria-label="Loại lệnh">
            <option value="">Mọi loại lệnh</option>
            {COMMAND_ACTIONS.map((a) => (
              <option key={a} value={a}>
                {AUDIT_ACTION_LABEL[a] ?? a}
              </option>
            ))}
          </select>
          {admin && (
            <select className="field w-44" value={operator} onChange={(e) => setOperator(e.target.value)} aria-label="Người thực hiện">
              <option value="">Mọi tài khoản</option>
              {operatorOptions.map((u) => (
                <option key={u} value={u}>
                  {u}
                </option>
              ))}
            </select>
          )}
          <select
            className="field w-48"
            value={computerId}
            onChange={(e) => {
              setRows(null); // không để lịch sử của máy trước hiện dưới bộ lọc máy mới
              setComputerId(e.target.value === '' ? '' : Number(e.target.value));
            }}
            aria-label="Máy trạm"
          >
            <option value="">Mọi máy trạm</option>
            {computerOptions.map(([id, name]) => (
              <option key={id} value={id}>
                {name}
              </option>
            ))}
          </select>
          <select className="field w-44" value={limit} onChange={(e) => setLimit(Number(e.target.value))} aria-label="Số bản ghi">
            {[100, 200, 500].map((n) => (
              <option key={n} value={n}>
                {n} lệnh gần nhất
              </option>
            ))}
          </select>
          {filtered && (
            <Button size="sm" variant="ghost" onClick={clearFilters}>
              Xóa bộ lọc
            </Button>
          )}
          <span className="ml-auto text-xs text-muted">
            {rows && (
              <>
                <span className="num font-semibold text-ink">{visible.length}</span>
                {visible.length !== rows.length && <span className="num">/{rows.length}</span>} lệnh
              </>
            )}
            {updatedAt && (
              <>
                {rows ? ' · ' : ''}cập nhật lúc <span className="num">{fmtTime(new Date(updatedAt).toISOString())}</span>
              </>
            )}
          </span>
        </div>

        {error && rows && (
          <Callout tone="warn" icon={<AlertTriangle />} className="m-4 mb-0 py-2 text-xs">
            Không làm mới được: {error}
          </Callout>
        )}
        {!rows ? (
          error ? (
            <ErrorState title="Không tải được lịch sử lệnh" message={error} onRetry={() => void load()} />
          ) : (
            <Loading text="Đang tải lịch sử lệnh..." />
          )
        ) : !visible.length ? (
          rows.length || computerId !== '' ? (
            <Empty
              icon={<Search />}
              title="Không có lệnh phù hợp"
              action={
                <Button size="sm" onClick={clearFilters}>
                  Xóa bộ lọc
                </Button>
              }
            >
              Thử đổi loại lệnh, máy trạm hoặc từ khóa tìm kiếm.
            </Empty>
          ) : (
            <Empty icon={<History />} title="Chưa có lệnh nào">
              {admin
                ? `Lệnh gửi từ trang Giám sát, Tổng quan hoặc ${tm.Exam} sẽ được ghi lại tại đây.`
                : `Lệnh bạn gửi từ trang Giám sát, Tổng quan hoặc ${tm.Exam} sẽ được ghi lại tại đây.`}
            </Empty>
          )
        ) : (
          <CommandHistoryTable rows={visible} />
        )}
        {rows && more != null && (
          <div className="flex items-center justify-center gap-3 border-t border-line p-3 text-xs text-muted">
            Đang hiện <span className="num">{rows.length}</span> lệnh gần nhất
            <Button size="sm" loading={moreBusy} onClick={() => void loadMore()}>
              Tải thêm {limit}
            </Button>
          </div>
        )}
      </div>
    </Page>
  );
}
