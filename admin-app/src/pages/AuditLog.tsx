import { AlertTriangle, History, RefreshCw, Search, X } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { api } from '../api/endpoints';
import { errorMessage } from '../api/http';
import type { AuditLog as Log } from '../api/types';
import { Avatar, Badge, Button, Callout, Empty, ErrorState, Loading, Page, PageHeader, cx } from '../components/ui';
import { Link } from 'react-router-dom';
import { fmtAuditDetails } from '../lib/auditDetails';
import { AUDIT_ACTION_LABEL, AUDIT_ACTION_TONE, fmtAgo, fmtDateTime } from '../lib/format';
import { useRoomNameOf } from '../store/computerStore';
import { useTerms } from '../store/termsStore';
import { matchesText } from '../lib/textSearch';
import { afterHead, afterMore, appendPage, nextPage, type PageState } from '../lib/paging';

export default function AuditLog() {
  const t = useTerms();
  const roomNameOf = useRoomNameOf();
  const [rows, setRows] = useState<Log[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [q, setQ] = useState('');
  const [action, setAction] = useState('');
  const [limit, setLimit] = useState(100);
  const [paging, setPaging] = useState<PageState | null>(null);
  // Tăng mỗi lần tải lại từ đầu → bỏ kết quả "Tải thêm" cũ còn đang chờ
  const gen = useRef(0);
  const [moreBusy, setMoreBusy] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    const my = ++gen.current;
    try {
      const l = await api.auditLogs(limit);
      if (my !== gen.current) return;
      setRows(l);
      setPaging(afterHead(null, l.length, limit));
      setError(null);
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setLoading(false);
    }
  }, [limit]);
  useEffect(() => {
    void load();
  }, [load]);

  // Chỉ liệt kê thao tác có trong dữ liệu đã tải, xếp theo nhãn tiếng Việt.
  const actions = useMemo(
    () => [...new Set((rows ?? []).map((r) => r.action))].sort((a, b) => (AUDIT_ACTION_LABEL[a] ?? a).localeCompare(AUDIT_ACTION_LABEL[b] ?? b, 'vi')),
    [rows],
  );
  const visible = useMemo(() => {
    return (rows ?? []).filter(
      (r) =>
        (!action || r.action === action) &&
        matchesText(q, [r.username, r.targetComputerName, r.details, fmtAuditDetails(r.action, r.details, roomNameOf)]),
    );
  }, [rows, q, action]);
  const filtered = !!action || !!q.trim();
  // FT-12: tải trang cũ hơn
  const more = rows ? nextPage(paging) : null;
  const loadMore = async () => {
    if (more == null || moreBusy) return;
    const my = gen.current;
    setMoreBusy(true);
    try {
      const l = await api.auditLogs(limit, more);
      if (my !== gen.current) return;
      setRows((p) => appendPage(p ?? [], l));
      setPaging((s) => afterMore(s ?? { pages: 1, done: false }, l.length, limit));
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setMoreBusy(false);
    }
  };
  const clearFilters = () => {
    setAction('');
    setQ('');
  };

  return (
    <Page>
      <PageHeader
        title="Nhật ký hoạt động"
        subtitle="Thao tác của mọi tài khoản"
        actions={
          <Button icon={<RefreshCw className={cx('h-4 w-4', loading && 'animate-spin')} />} onClick={() => void load()} disabled={loading}>
            Làm mới
          </Button>
        }
      />

      <div className="card overflow-hidden">
        <div className="flex flex-wrap items-center gap-3 border-b border-line p-4">
          <div className="relative w-full sm:w-72">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted" />
            <input
              className="field pl-9 pr-8"
              placeholder="Tìm tài khoản, máy, chi tiết..."
              aria-label="Tìm trong nhật ký"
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
          <select className="field w-52" value={action} onChange={(e) => setAction(e.target.value)} aria-label="Loại thao tác">
            <option value="">Mọi thao tác</option>
            {actions.map((a) => (
              <option key={a} value={a}>
                {AUDIT_ACTION_LABEL[a] ?? a}
              </option>
            ))}
          </select>
          <select className="field w-52" value={limit} onChange={(e) => setLimit(Number(e.target.value))} aria-label="Số bản ghi">
            {[100, 300, 1000].map((n) => (
              <option key={n} value={n}>
                {n} bản ghi gần nhất
              </option>
            ))}
          </select>
          {filtered && (
            <Button size="sm" variant="ghost" onClick={clearFilters}>
              Xóa bộ lọc
            </Button>
          )}
          {rows && (
            <span className="ml-auto text-xs text-muted">
              <span className="num font-semibold text-ink">{visible.length}</span>
              {visible.length !== rows.length && <span className="num">/{rows.length}</span>} bản ghi
            </span>
          )}
        </div>

        {error && rows && (
          <Callout tone="warn" icon={<AlertTriangle />} className="m-4 mb-0 py-2 text-xs">
            Không làm mới được: {error}
          </Callout>
        )}
        {error && !rows ? (
          <ErrorState title="Không tải được nhật ký" message={error} onRetry={() => void load()} />
        ) : !rows ? (
          <Loading text="Đang tải nhật ký..." />
        ) : !visible.length ? (
          rows.length ? (
            <Empty
              icon={<Search />}
              title="Không có bản ghi phù hợp"
              action={
                <Button size="sm" onClick={clearFilters}>
                  Xóa bộ lọc
                </Button>
              }
            >
              Thử đổi loại thao tác hoặc từ khóa tìm kiếm.
            </Empty>
          ) : (
            <Empty icon={<History />} title="Chưa có nhật ký">
              Thao tác của các tài khoản (khóa máy, trình chiếu, {t.exam}, quản trị...) sẽ được ghi lại tại đây.
            </Empty>
          )
        ) : (
          <div className="overflow-x-auto">
            <table className="table-base min-w-[860px]">
              <thead>
                <tr>
                  <th className="w-44">Thời gian</th>
                  <th className="w-44">Tài khoản</th>
                  <th className="w-52">Thao tác</th>
                  <th className="w-40">Đối tượng</th>
                  <th>Chi tiết</th>
                </tr>
              </thead>
              <tbody>
                {visible.map((r) => (
                  <tr key={r.id}>
                    <td>
                      <span className="num block whitespace-nowrap text-xs">{fmtDateTime(r.createdAt)}</span>
                      {Date.now() - new Date(r.createdAt).getTime() < 86_400_000 && <span className="block text-2xs text-muted">{fmtAgo(r.createdAt)}</span>}
                    </td>
                    <td>
                      <span className="flex items-center gap-2.5">
                        <Avatar name={r.username} size={26} />
                        <span className="text-sm font-medium">{r.username}</span>
                      </span>
                    </td>
                    <td>
                      <Badge size="sm" tone={AUDIT_ACTION_TONE[r.action] ?? 'muted'}>
                        {AUDIT_ACTION_LABEL[r.action] ?? r.action}
                      </Badge>
                    </td>
                    <td className="font-mono text-xs">
                      {r.targetComputerId != null && r.targetComputerName ? (
                        <Link to={`/computers/${r.targetComputerId}`} className="hover:text-accent hover:underline" title={`Xem chi tiết ${r.targetComputerName}`}>
                          {r.targetComputerName}
                        </Link>
                      ) : (
                        r.targetComputerName ?? <span className="text-muted">—</span>
                      )}
                    </td>
                    <td className="text-ink/85" title={r.details ?? undefined}>
                      {fmtAuditDetails(r.action, r.details, roomNameOf) ?? <span className="text-muted">—</span>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {more != null && (
          <div className="flex items-center justify-center gap-3 border-t border-line p-3 text-xs text-muted">
            Đang hiện <span className="num">{rows!.length}</span> bản ghi gần nhất
            <Button size="sm" loading={moreBusy} onClick={() => void loadMore()}>
              Tải thêm {limit}
            </Button>
          </div>
        )}
      </div>
    </Page>
  );
}
