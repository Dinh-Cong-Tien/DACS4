// v1.13 (docs/03 Mục 18.5, docs/06 Mục 11): tab "Ứng dụng" của báo cáo buổi – thanh ngang top ứng dụng cả phòng
// (thời gian, số máy, nhãn "Bị chặn" theo chính sách hiện tại) + bảng từng máy.
import { AppWindow, Search } from 'lucide-react';
import { useMemo, useState } from 'react';
import type { AppUsage } from '../api/types';
import { friendlyAppName } from '../lib/appNames';
import { fmtUsage, usageBars } from '../lib/appUsage';
import { normHeader } from '../lib/roster';
import { Badge, Empty, Loading, cx } from './ui';

export function AppUsagePanel({ usage, error }: { usage: AppUsage | null; error?: string | null }) {
  const [query, setQuery] = useState('');
  const bars = useMemo(() => (usage ? usageBars(usage.apps, usage.totalSeconds, 15) : []), [usage]);
  const computers = useMemo(() => {
    const q = normHeader(query);
    return (usage?.computers ?? []).filter(
      (c) => !q || normHeader(c.computerName).includes(q) || c.apps.some((a) => normHeader(a.process).includes(q) || normHeader(friendlyAppName(a.process)).includes(q)),
    );
  }, [usage, query]);
  if (error) return <Empty compact title="Không tải được thời gian dùng ứng dụng">{error}</Empty>;
  if (!usage) return <Loading text="Đang tải thời gian dùng ứng dụng..." />;
  if (!bars.length)
    return (
      <Empty compact icon={<AppWindow />} title="Chưa có dữ liệu ứng dụng">
        Máy trạm gửi ứng dụng đang dùng trong lúc buổi diễn ra (cần Agent v1.12 trở lên).
      </Empty>
    );
  return (
    <div className="grid gap-5 p-4 xl:grid-cols-[minmax(0,5fr)_minmax(0,6fr)]">
      <section>
        <div className="mb-2 flex items-baseline justify-between gap-3">
          <h3 className="text-sm font-semibold">Ứng dụng dùng nhiều (cả phòng)</h3>
          <span className="num text-xs text-muted">Tổng {fmtUsage(usage.totalSeconds)}</span>
        </div>
        <ul className="space-y-2">
          {bars.map((b) => (
            <li key={b.process} title={`${b.name} (${b.process}) – ${fmtUsage(b.seconds)} · ${b.share}% tổng thời gian${b.computers != null ? ` · ${b.computers} máy` : ''}`}>
              <div className="mb-0.5 flex items-center gap-2 text-xs">
                <span className="truncate font-medium text-ink">{b.name}</span>
                {b.name.toLowerCase() !== b.process.toLowerCase().replace(/\.exe$/, '') && <span className="hidden truncate font-mono text-2xs text-muted sm:inline">{b.process}</span>}
                {b.blocked && (
                  <Badge tone="crit" size="sm" title="Theo chính sách kiểm soát ứng dụng hiện tại của phòng">
                    Bị chặn
                  </Badge>
                )}
                <span className="num ml-auto shrink-0 text-ink/85">{fmtUsage(b.seconds)}</span>
                {b.computers != null && <span className="num w-14 shrink-0 text-right text-muted">{b.computers} máy</span>}
              </div>
              <div className="h-2 w-full overflow-hidden rounded-full bg-surface3">
                <div className={cx('h-full rounded-full', b.blocked ? 'bg-crit/80' : 'bg-accent')} style={{ width: `${b.pct}%` }} />
              </div>
            </li>
          ))}
        </ul>
        {usage.apps.length > bars.length && <p className="mt-2 text-2xs text-muted">Hiện {bars.length}/{usage.apps.length} ứng dụng – xuất Excel để xem đủ.</p>}
      </section>
      <section className="min-w-0">
        <div className="mb-2 flex items-center justify-between gap-3">
          <h3 className="text-sm font-semibold">Theo từng máy</h3>
          <div className="relative w-56">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted" />
            <input className="field h-8 pl-8 text-xs" placeholder="Tìm máy, ứng dụng..." value={query} onChange={(e) => setQuery(e.target.value)} aria-label="Tìm máy hoặc ứng dụng" />
          </div>
        </div>
        <div className="max-h-[460px] overflow-auto rounded-lg border border-line">
          <table className="table-base">
            <thead>
              <tr>
                <th>Máy</th>
                <th className="text-right">Tổng</th>
                <th>Ứng dụng dùng nhiều</th>
              </tr>
            </thead>
            <tbody>
              {computers.map((c) => (
                <tr key={c.computerId}>
                  <td className="whitespace-nowrap text-sm font-medium">{c.computerName}</td>
                  <td className="num whitespace-nowrap text-right text-sm">{fmtUsage(c.totalSeconds)}</td>
                  <td>
                    <div className="flex flex-wrap gap-1">
                      {[...c.apps]
                        .sort((a, b) => b.seconds - a.seconds)
                        .slice(0, 5)
                        .map((a) => (
                          <span key={a.process} className="inline-flex items-center gap-1 rounded-md bg-surface2 px-1.5 py-0.5 text-2xs ring-1 ring-inset ring-line" title={a.process}>
                            {friendlyAppName(a.process)}
                            <span className="num text-muted">{fmtUsage(a.seconds)}</span>
                          </span>
                        ))}
                      {!c.apps.length && <span className="text-xs text-muted">—</span>}
                    </div>
                  </td>
                </tr>
              ))}
              {!computers.length && (
                <tr>
                  <td colSpan={3} className="py-6 text-center text-xs text-muted">
                    Không có máy phù hợp.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
