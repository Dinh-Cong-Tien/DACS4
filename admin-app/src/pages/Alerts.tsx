// Trang "Cảnh báo tài nguyên" (v1.3, docs/06 Mục 6.7): danh sách cảnh báo CPU/RAM/Ổ đĩa vượt ngưỡng,
// xác nhận đã xem, cập nhật trực tiếp qua /topic/alerts; ADMIN chỉnh ngưỡng cảnh báo, giảng viên xem ngưỡng.
import { AlertTriangle, BellRing, CheckCircle2, Gauge, RefreshCw, RotateCcw, Save, SlidersHorizontal, Usb } from 'lucide-react';
import { useSearchParams } from 'react-router-dom';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { api } from '../api/endpoints';
import { apiError, errorMessage } from '../api/http';
import { realtime, useConnection } from '../api/realtime';
import type { AlertMetric, AlertRule, ResourceAlert, ResourceAlertEvent } from '../api/types';
import { AlertTable, METRIC_ICON } from '../components/AlertTable';
import { Badge, Button, Callout, Card, Empty, ErrorState, Loading, Page, PageHeader, Segmented, Tabs, Toggle, cx, toast } from '../components/ui';
import { UsbEventsPanel } from '../components/UsbEventsPanel';
import { applyAlertEvent } from '../lib/alerts';
import { filterAlerts, groupAlerts } from '../lib/alertGroups';
import { RULE_LIMITS, ruleError, ruleSummary, sameRule } from '../lib/alertRules';
import { createLatest } from '../lib/latest';
import { fmtDuration, METRIC_LABEL } from '../lib/format';
import { isAdmin, useAuth } from '../store/authStore';

type Filter = 'OPEN' | 'ALL';
const LIMIT = 200;

export default function Alerts() {
  // v1.12: tab "Thiết bị USB" (?tab=usb – chuông thông báo mở thẳng tab này)
  const [params, setParams] = useSearchParams();
  const tab: 'resource' | 'usb' = params.get('tab') === 'usb' ? 'usb' : 'resource';
  const setTab = (t: 'resource' | 'usb') => setParams(t === 'usb' ? { tab: 'usb' } : {}, { replace: true });
  const tabs = (
    <Tabs
      className="mb-4"
      value={tab}
      onChange={setTab}
      items={[
        { key: 'resource', label: 'Tài nguyên', icon: <Gauge /> },
        { key: 'usb', label: 'Thiết bị USB', icon: <Usb /> },
      ]}
    />
  );
  if (tab === 'resource') return <ResourceAlerts tabs={tabs} />;
  return (
    <Page>
      <PageHeader title="Thiết bị USB" subtitle="Lịch sử cắm / rút USB trên máy trạm (chỉ ghi nhận, không chặn)." />
      {tabs}
      <UsbEventsPanel />
    </Page>
  );
}

function ResourceAlerts({ tabs }: { tabs: React.ReactNode }) {
  const admin = isAdmin(useAuth((s) => s.user));
  const conn = useConnection((s) => s.state);
  const [filter, setFilter] = useState<Filter>('OPEN');
  // FT-07: lọc theo chỉ số / máy, gộp cảnh báo trùng
  const [metric, setMetric] = useState<AlertMetric | 'ALL'>('ALL');
  const [query, setQuery] = useState('');
  const [grouped, setGrouped] = useState(true);
  const [bulkBusy, setBulkBusy] = useState(false);
  const [rows, setRows] = useState<ResourceAlert[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [now, setNow] = useState(Date.now());
  const latest = useMemo(createLatest, []);
  useEffect(() => latest.cancel, [latest]);

  const load = useCallback(() => {
    setLoading(true);
    return latest.run(
      () => api.alerts({ status: filter, limit: LIMIT }),
      (l) => {
        setRows(l);
        setError(null);
        setNow(Date.now());
        setLoading(false);
      },
      (e) => {
        setError(errorMessage(e));
        setLoading(false);
      },
    );
  }, [filter, latest]);

  // Đổi bộ lọc → xóa bảng cũ (không hiện "Tất cả" dưới nhãn "Đang mở"), tải lại; kết nối lại STOMP → tải lại.
  useEffect(() => {
    setRows(null);
    setError(null);
    const off = realtime.onConnected(() => void load());
    if (!realtime.isConnected) void load();
    return off;
  }, [load]);

  useEffect(() => realtime.subscribe('/topic/alerts', (e: ResourceAlertEvent) => setRows((l) => (l ? applyAlertEvent(l, e, { status: filter }) : l))), [filter]);

  // Thời lượng cảnh báo đang mở tăng dần theo đồng hồ.
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 15_000);
    return () => clearInterval(t);
  }, []);

  const openCount = useMemo(() => (rows ?? []).filter((r) => r.status === 'OPEN').length, [rows]);
  const unacked = useMemo(() => (rows ?? []).filter((r) => r.status === 'OPEN' && !r.acknowledgedBy).length, [rows]);
  const live = conn === 'connected';
  const shown = useMemo(() => filterAlerts(rows ?? [], { metric, query }), [rows, metric, query]);
  const groups = useMemo(() => groupAlerts(shown, grouped), [shown, grouped]);
  const pendingIds = useMemo(() => shown.filter((r) => r.status === 'OPEN' && !r.acknowledgedBy).map((r) => r.id), [shown]);
  const ackAll = async () => {
    setBulkBusy(true);
    let ok = 0;
    for (const id of pendingIds) {
      try {
        const a = await api.ackAlert(id);
        ok++;
        setRows((l) => (l ? l.map((x) => (x.id === a.id ? a : x)) : l));
      } catch {
        /* đếm lỗi bên dưới */
      }
    }
    setBulkBusy(false);
    if (ok === pendingIds.length) toast('success', `Đã xác nhận ${ok} cảnh báo`);
    else toast('warning', `Đã xác nhận ${ok}/${pendingIds.length} cảnh báo`, 'Một số cảnh báo không xác nhận được – thử lại sau.');
  };

  return (
    <Page>
      <PageHeader
        title="Cảnh báo tài nguyên"
        subtitle="Máy có CPU, RAM hoặc ổ đĩa vượt ngưỡng liên tục – tự đóng khi giảm dưới ngưỡng 5%."
        meta={
          rows && filter === 'OPEN' ? (
            <>
              {openCount > 0 ? (
                <Badge tone="crit" dot pulse>
                  <span className="num">{openCount}</span> đang mở
                </Badge>
              ) : (
                <Badge tone="muted">Không có cảnh báo đang mở</Badge>
              )}
              {unacked > 0 && (
                <Badge tone="warn">
                  <span className="num">{unacked}</span> chưa xác nhận
                </Badge>
              )}
            </>
          ) : null
        }
        actions={
          <Button icon={<RefreshCw className={cx('h-4 w-4', loading && 'animate-spin')} />} onClick={() => void load()} disabled={loading}>
            Làm mới
          </Button>
        }
      />
      {tabs}

      <div className="space-y-4">
        {!admin && <RulesCard admin={false} />}
        <div className="card min-w-0 overflow-hidden">
          <div className="flex flex-wrap items-center gap-3 border-b border-line p-4">
            <Segmented
              label="Lọc cảnh báo"
              value={filter}
              onChange={setFilter}
              items={[
                { key: 'OPEN', label: 'Đang mở', tone: 'crit' },
                { key: 'ALL', label: 'Tất cả (30 ngày)' },
              ]}
            />
            {rows && filter === 'ALL' && (
              <span className="text-xs text-muted">
                <span className="num font-semibold text-ink">{rows.length}</span> cảnh báo{rows.length >= LIMIT ? ` (${LIMIT} gần nhất)` : ''}
              </span>
            )}
            <Segmented
              label="Lọc theo chỉ số"
              value={metric}
              onChange={setMetric}
              items={[
                { key: 'ALL', label: 'Mọi chỉ số' },
                { key: 'CPU', label: 'CPU' },
                { key: 'RAM', label: 'RAM' },
                { key: 'DISK', label: 'Ổ đĩa' },
              ]}
            />
            <input className="field h-8 w-44" placeholder="Lọc theo tên máy" aria-label="Lọc cảnh báo theo tên máy" value={query} onChange={(e) => setQuery(e.target.value)} />
            <Toggle checked={grouped} onChange={setGrouped}>
              <span className="text-xs">Gộp trùng</span>
            </Toggle>
            {pendingIds.length > 1 && (
              <Button size="sm" variant="soft" loading={bulkBusy} icon={<CheckCircle2 className="h-3.5 w-3.5" />} onClick={() => void ackAll()}>
                Xác nhận tất cả ({pendingIds.length})
              </Button>
            )}
            <span className={cx('ml-auto inline-flex items-center gap-1.5 text-xs', live ? 'text-muted' : 'text-warn')} title={live ? 'Nhận cảnh báo mới qua kết nối realtime' : 'Mất kết nối realtime – bảng sẽ tải lại khi kết nối lại'}>
              <span className={cx('h-1.5 w-1.5 rounded-full', live ? 'animate-pulse bg-ok' : 'bg-warn')} />
              {live ? 'Cập nhật trực tiếp' : 'Tạm ngưng cập nhật'}
            </span>
          </div>
          {error && rows && (
            <Callout tone="warn" icon={<AlertTriangle />} className="m-4 mb-0 py-2 text-xs">
              Không làm mới được: {error}
            </Callout>
          )}
          {!rows ? (
            error ? (
              <ErrorState title="Không tải được cảnh báo" message={error} onRetry={() => void load()} />
            ) : (
              <Loading text="Đang tải cảnh báo..." />
            )
          ) : !rows.length ? (
            filter === 'OPEN' ? (
              <Empty icon={<CheckCircle2 />} title="Không có cảnh báo đang mở">
                Mọi máy trạm đều dưới ngưỡng. Cảnh báo mới sẽ hiện ngay tại đây và trong chuông thông báo.
              </Empty>
            ) : (
              <Empty icon={<BellRing />} title="Chưa có cảnh báo nào trong 30 ngày">
                Cảnh báo đã đóng được giữ 30 ngày rồi tự xóa.
              </Empty>
            )
          ) : (
            !shown.length ? (
              <Empty icon={<BellRing />} title="Không có cảnh báo khớp bộ lọc">
                Đổi chỉ số hoặc xóa ô lọc tên máy.
              </Empty>
            ) : (
              <AlertTable rows={shown} groups={groups} now={now} onAcked={(a) => setRows((l) => (l ? l.map((x) => (x.id === a.id ? a : x)) : l))} />
            )
          )}
        </div>
        {/* Quản trị viên: chỉnh ngưỡng – đặt sau bảng để cảnh báo thật luôn nằm trên cùng */}
        {admin && <RulesCard admin />}
      </div>
    </Page>
  );
}

const DURATIONS = [0, 30, 60, 120, 300, 600, 1800, 3600];

/** Ngưỡng cảnh báo: ADMIN chỉnh được (PUT /alert-rules/{metric}); giảng viên chỉ xem. */
function RulesCard({ admin }: { admin: boolean }) {
  const [saved, setSaved] = useState<AlertRule[] | null>(null);
  const [draft, setDraft] = useState<AlertRule[]>([]);
  const [busy, setBusy] = useState<AlertMetric | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [forbidden, setForbidden] = useState(false);

  const load = useCallback(() => {
    setErr(null);
    api
      .alertRules()
      .then((r) => {
        setSaved(r);
        setDraft(r);
      })
      .catch((e) => setErr(errorMessage(e)));
  }, []);
  useEffect(load, [load]);

  const patch = (metric: AlertMetric, p: Partial<AlertRule>) => setDraft((d) => d.map((r) => (r.metric === metric ? { ...r, ...p } : r)));
  const savedOf = (m: AlertMetric) => saved?.find((x) => x.metric === m);
  const dirtyCount = draft.filter((r) => !sameRule(r, savedOf(r.metric))).length;
  const editable = admin && !forbidden;

  const save = async (r: AlertRule) => {
    setBusy(r.metric);
    try {
      const n = await api.updateAlertRule(r);
      setSaved((s) => (s ? s.map((x) => (x.metric === n.metric ? n : x)) : s));
      setDraft((d) => d.map((x) => (x.metric === n.metric ? n : x)));
      toast('success', `Đã lưu ngưỡng ${METRIC_LABEL[n.metric]}`, ruleSummary(n));
    } catch (e) {
      const a = apiError(e);
      if (a.status === 403) {
        // Vai trò đã bị hạ ở Server trong lúc đang đăng nhập → chuyển sang chế độ chỉ xem.
        setForbidden(true);
        setDraft(saved ?? []);
        toast('error', 'Không có quyền chỉnh ngưỡng', 'Chỉ quản trị viên được thay đổi ngưỡng cảnh báo.');
      } else toast('error', `Không lưu được ngưỡng ${METRIC_LABEL[r.metric]}`, a.message);
    } finally {
      setBusy(null);
    }
  };

  // Giảng viên chỉ xem → 1 dòng tóm tắt, không chiếm cả khối phía trên bảng cảnh báo
  if (!editable && saved && !err) {
    if (!saved.length) return null;
    return (
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 rounded-lg border border-line bg-surface2/50 px-4 py-2 text-xs text-muted" title="Chỉ quản trị viên được thay đổi ngưỡng cảnh báo">
        <span className="flex items-center gap-1.5 font-medium text-ink/85">
          <SlidersHorizontal className="h-3.5 w-3.5" /> Ngưỡng
        </span>
        {saved.map((r) => (
          <span key={r.metric} className={cx('whitespace-nowrap', !r.enabled && 'line-through opacity-60')}>
            <b className="font-semibold text-ink/85">{METRIC_LABEL[r.metric]}</b> {ruleSummary(r)}
          </span>
        ))}
      </div>
    );
  }

  return (
    <Card
      title="Ngưỡng cảnh báo"
      subtitle="Áp dụng cho mọi máy trạm"
      icon={<SlidersHorizontal className="h-4 w-4" />}
      bodyClassName="p-0"
      actions={
        editable && dirtyCount > 0 ? (
          <Badge tone="warn" size="sm" dot>
            <span className="num">{dirtyCount}</span> thay đổi chưa lưu
          </Badge>
        ) : !editable ? (
          <span title="Chỉ quản trị viên được thay đổi ngưỡng cảnh báo">
            <Badge tone="muted" size="sm">
              Chỉ xem
            </Badge>
          </span>
        ) : undefined
      }
    >
      {err ? (
        <ErrorState title="Không tải được ngưỡng cảnh báo" message={err} onRetry={load} className="py-6" />
      ) : !saved ? (
        <Loading />
      ) : !editable ? (
        <ul className="grid divide-y divide-line sm:grid-cols-3 sm:divide-x sm:divide-y-0">
          {saved.map((r) => (
            <li key={r.metric} className="flex items-center gap-3 px-5 py-3.5">
              <span className={cx('grid h-8 w-8 shrink-0 place-items-center rounded-lg [&>svg]:h-4 [&>svg]:w-4', r.enabled ? 'bg-accent/[0.12] text-accent' : 'bg-surface3 text-muted')}>
                {METRIC_ICON[r.metric]}
              </span>
              <div className="min-w-0">
                <div className="text-sm font-semibold">{METRIC_LABEL[r.metric]}</div>
                <div className="text-2xs tabular-nums text-muted">{ruleSummary(r)}</div>
              </div>
            </li>
          ))}
        </ul>
      ) : (
        <ul className="grid divide-y divide-line lg:grid-cols-3 lg:divide-x lg:divide-y-0">
          {draft.map((r) => {
            const changed = !sameRule(r, savedOf(r.metric));
            const problem = ruleError(r);
            const inputId = `thr-${r.metric}`;
            return (
              <li key={r.metric} className={cx('px-5 py-4 transition', changed && 'bg-warn/[0.04]')}>
                <div className="flex items-center gap-3">
                  <span className={cx('grid h-8 w-8 place-items-center rounded-lg [&>svg]:h-4 [&>svg]:w-4', r.enabled ? 'bg-accent/[0.12] text-accent' : 'bg-surface3 text-muted')}>
                    {METRIC_ICON[r.metric]}
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2 text-sm font-semibold">
                      {METRIC_LABEL[r.metric]}
                      {changed && <span className="h-1.5 w-1.5 rounded-full bg-warn" title="Chưa lưu" />}
                    </div>
                    <div className="text-2xs tabular-nums text-muted">{problem ? '—' : ruleSummary(r)}</div>
                  </div>
                  <Toggle checked={r.enabled} onChange={(v) => patch(r.metric, { enabled: v })} label={`Bật cảnh báo ${METRIC_LABEL[r.metric]}`} />
                </div>

                <div className={cx('mt-3.5 grid grid-cols-[1fr_auto] items-center gap-3', !r.enabled && 'opacity-60')} title={r.enabled ? undefined : 'Bật cảnh báo để chỉnh ngưỡng'}>
                  <input
                    type="range"
                    min={RULE_LIMITS.thresholdMin}
                    max={RULE_LIMITS.thresholdMax}
                    step={1}
                    value={Number.isFinite(r.thresholdPercent) ? r.thresholdPercent : RULE_LIMITS.thresholdMin}
                    disabled={!r.enabled}
                    onChange={(e) => patch(r.metric, { thresholdPercent: Number(e.target.value) })}
                    className="w-full accent-[rgb(var(--accent))] disabled:cursor-not-allowed"
                    aria-label={`Ngưỡng ${METRIC_LABEL[r.metric]} (thanh trượt)`}
                  />
                  <div className="relative w-[84px]">
                    <input
                      id={inputId}
                      type="number"
                      inputMode="decimal"
                      min={RULE_LIMITS.thresholdMin}
                      max={RULE_LIMITS.thresholdMax}
                      step={1}
                      className={cx('field num h-8 pr-7 text-right', problem && 'border-crit/70')}
                      value={Number.isFinite(r.thresholdPercent) ? r.thresholdPercent : ''}
                      disabled={!r.enabled}
                      onChange={(e) => patch(r.metric, { thresholdPercent: e.target.value === '' ? NaN : Number(e.target.value) })}
                      aria-label={`Ngưỡng ${METRIC_LABEL[r.metric]} (%)`}
                      aria-invalid={!!problem}
                    />
                    <span className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 text-xs text-muted">%</span>
                  </div>
                </div>

                <div className="mt-3 flex items-center gap-2">
                  <label className={cx('whitespace-nowrap text-xs text-muted', !r.enabled && 'opacity-60')} htmlFor={`dur-${r.metric}`} title="Chỉ số phải vượt ngưỡng liên tục trong khoảng này mới báo">
                    Kéo dài
                  </label>
                  <select
                    id={`dur-${r.metric}`}
                    className="field h-8 w-32 text-xs disabled:opacity-60"
                    value={r.durationSeconds}
                    disabled={!r.enabled}
                    onChange={(e) => patch(r.metric, { durationSeconds: Number(e.target.value) })}
                  >
                    {[...new Set([...DURATIONS, r.durationSeconds])]
                      .sort((a, b) => a - b)
                      .map((d) => (
                        <option key={d} value={d}>
                          {d === 0 ? 'Báo ngay' : fmtDuration(d)}
                        </option>
                      ))}
                  </select>
                  <div className="ml-auto flex items-center gap-1.5">
                    {changed && (
                      <Button
                        size="xs"
                        variant="ghost"
                        icon={<RotateCcw className="h-3.5 w-3.5" />}
                        title="Hoàn tác thay đổi"
                        aria-label={`Hoàn tác thay đổi ngưỡng ${METRIC_LABEL[r.metric]}`}
                        disabled={busy === r.metric}
                        onClick={() => setDraft((d) => d.map((x) => (x.metric === r.metric ? savedOf(r.metric) ?? x : x)))}
                      />
                    )}
                    <Button
                      size="xs"
                      variant="primary"
                      disabled={!changed || !!problem}
                      loading={busy === r.metric}
                      icon={<Save className="h-3.5 w-3.5" />}
                      onClick={() => void save(r)}
                      title={problem ?? (changed ? `Lưu ngưỡng ${METRIC_LABEL[r.metric]}` : 'Chưa có thay đổi')}
                    >
                      Lưu
                    </Button>
                  </div>
                </div>
                {problem && (
                  <div className="mt-2 text-2xs text-crit" role="alert">
                    {problem}
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
      {editable && saved && !err && (
        <div className="border-t border-line bg-surface2/50 px-5 py-2.5 text-2xs leading-relaxed text-muted">
          Tắt một cảnh báo sẽ đóng các cảnh báo đang mở của chỉ số đó. Mỗi lần lưu được ghi vào nhật ký hoạt động.
        </div>
      )}
    </Card>
  );
}
