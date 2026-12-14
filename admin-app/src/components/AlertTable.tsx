// Bảng cảnh báo tài nguyên (trang Cảnh báo + tab "Cảnh báo" ở chi tiết máy, v1.3).
import { BellOff, Check, CheckCheck, Cpu, ExternalLink, HardDrive, MemoryStick } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { api } from '../api/endpoints';
import { errorMessage } from '../api/http';
import type { AlertMetric, Metrics, ResourceAlert } from '../api/types';
import { alertDurationSeconds } from '../lib/alerts';
import { fmtAgo, fmtDateTime, fmtDuration, METRIC_LABEL } from '../lib/format';
import { useComputers } from '../store/computerStore';
import { isSnoozed, snooze, SNOOZE_CHOICES, unsnooze, useSnooze } from '../lib/alertSnooze';
import type { AlertRow } from '../lib/alertGroups';
import { Badge, Button, MiddleTruncate, cx, toast } from './ui';

function liveValue(m: Metrics | null | undefined, metric: AlertMetric): number | null {
  if (!m) return null;
  return metric === 'CPU' ? m.cpuPercent : metric === 'RAM' ? m.ramPercent : m.diskPercent;
}

/** 97 → "97%", 95.44 → "95.4%" (không hiện ".0" thừa). */
const pct = (v: number) => `${Number.isInteger(Math.round(v * 10) / 10) ? Math.round(v) : (Math.round(v * 10) / 10).toFixed(1)}%`;

export const METRIC_ICON: Record<AlertMetric, ReactNode> = {
  CPU: <Cpu />,
  RAM: <MemoryStick />,
  DISK: <HardDrive />,
};

export function AlertTable({
  rows,
  onAcked,
  showComputer = true,
  now = Date.now(),
  groups,
}: {
  rows: ResourceAlert[];
  /** FT-07: dòng đã gộp (cùng máy + chỉ số) – có thì hiện "×N" và Xác nhận cả nhóm. */
  groups?: AlertRow[];
  /** Server trả DTO đã xác nhận → cập nhật danh sách tại chỗ (sự kiện ACKED cũng tới qua STOMP). */
  onAcked: (a: ResourceAlert) => void;
  showComputer?: boolean;
  now?: number;
}) {
  const [busy, setBusy] = useState<number | null>(null);
  const navigate = useNavigate();
  const computers = useComputers((s) => s.computers);
  const snoozeUntil = useSnooze((s) => s.until);
  const groupOf = new Map((groups ?? []).map((g) => [g.alert.id, g]));
  const list = groups ? groups.map((g) => g.alert) : rows;
  const ack = async (a: ResourceAlert) => {
    setBusy(a.id);
    try {
      const ids = groupOf.get(a.id)?.unackedIds ?? [a.id];
      for (const id of ids.length ? ids : [a.id]) onAcked(await api.ackAlert(id));
    } catch (e) {
      toast('error', 'Không xác nhận được cảnh báo', errorMessage(e));
    } finally {
      setBusy(null);
    }
  };
  return (
    <div className="overflow-x-auto">
      <table className={cx('table-base', showComputer ? 'min-w-[860px]' : 'min-w-[700px]')}>
        <thead>
          <tr>
            <th className="w-44">Trạng thái</th>
            {showComputer && <th className="w-36">Máy</th>}
            <th className="w-40">Chỉ số</th>
            <th className="w-40">Bắt đầu</th>
            <th className="w-32">Thời lượng</th>
            <th>Xác nhận</th>
          </tr>
        </thead>
        <tbody>
          {list.map((a) => {
            const g = groupOf.get(a.id);
            const snoozed = isSnoozed(snoozeUntil, a.computerId, now);
            const open = a.status === 'OPEN';
            // OPEN: Server chỉ lưu giá trị lúc mở (đỉnh thật ghi khi đóng) → ưu tiên chỉ số realtime nếu máy thuộc phòng đang xem.
            const live = open ? liveValue(computers[a.computerId]?.latestMetrics, a.metric) : null;
            const shown = live ?? a.peakPercent;
            const valueLabel = !open ? 'đỉnh' : live != null ? 'hiện tại' : 'lúc mở';
            return (
              <tr key={a.id}>
                <td>
                  {open ? (
                    <Badge tone="crit" dot pulse size="sm">
                      Đang vượt ngưỡng
                    </Badge>
                  ) : (
                    <Badge tone="ok" size="sm" icon={<Check className="h-3 w-3" />}>
                      Đã bình thường
                    </Badge>
                  )}
                </td>
                {showComputer && (
                  <td>
                    {/* Tên máy không xuống dòng giữa chữ; thiếu chỗ thì cắt ở giữa */}
                    <Link to={`/computers/${a.computerId}`} className="block max-w-[11rem] text-sm font-medium text-ink hover:text-accent hover:underline" title={`${a.computerName} – mở chi tiết máy`}>
                      <MiddleTruncate text={a.computerName} />
                    </Link>
                    {g && g.count > 1 && (
                      <span className="ml-1.5 rounded bg-surface3 px-1.5 py-0.5 text-xs font-semibold text-muted" title={`${g.count} cảnh báo cùng chỉ số của máy này được gộp lại`}>
                        ×{g.count}
                      </span>
                    )}
                    {snoozed && (
                      <span className="mt-0.5 flex items-center gap-1 text-xs text-muted">
                        <BellOff className="h-3 w-3" /> đang tạm hoãn
                      </span>
                    )}
                  </td>
                )}
                <td>
                  <span className="flex items-center gap-2">
                    <span className={cx('grid h-7 w-7 place-items-center rounded-lg [&>svg]:h-3.5 [&>svg]:w-3.5', open ? 'bg-crit/[0.12] text-crit' : 'bg-surface3 text-muted')}>
                      {METRIC_ICON[a.metric]}
                    </span>
                    <span className="leading-tight">
                      <span className="block text-sm font-semibold">
                        {METRIC_LABEL[a.metric]} <span className={cx('num', open && 'text-crit')}>{pct(shown)}</span>
                      </span>
                      <span className="block whitespace-nowrap text-2xs text-muted">
                        {valueLabel} · ngưỡng <span className="num">{pct(a.thresholdPercent)}</span>
                      </span>
                    </span>
                  </span>
                </td>
                <td>
                  <span className="num block whitespace-nowrap text-xs">{fmtDateTime(a.startedAt)}</span>
                  {now - new Date(a.startedAt).getTime() < 86_400_000 && <span className="block text-2xs text-muted">{fmtAgo(a.startedAt, now)}</span>}
                </td>
                <td className="whitespace-nowrap text-xs tabular-nums text-ink/85">{fmtDuration(alertDurationSeconds(a, now))}</td>
                <td>
                  {a.acknowledgedBy ? (
                    <span className="flex items-start gap-1.5 text-xs text-muted">
                      <CheckCheck className="mt-0.5 h-3.5 w-3.5 shrink-0 text-ok" />
                      <span className="leading-tight">
                        <span className="block font-medium text-ink/85">Đã xem · {a.acknowledgedBy}</span>
                        <span className="num block whitespace-nowrap text-2xs">{fmtDateTime(a.acknowledgedAt)}</span>
                      </span>
                    </span>
                  ) : !open ? (
                    <span className="text-xs text-muted" title="Cảnh báo đã tự đóng khi chỉ số trở lại bình thường">
                      Không cần xác nhận
                    </span>
                  ) : (
                    <span className="flex flex-wrap items-center gap-1.5">
                      <Button size="xs" variant="soft" loading={busy === a.id} icon={<Check className="h-3.5 w-3.5" />} onClick={() => void ack(a)}>
                        {g && g.unackedIds.length > 1 ? `Xác nhận ${g.unackedIds.length}` : 'Xác nhận đã xem'}
                      </Button>
                      {showComputer && (
                        <Button size="xs" variant="ghost" icon={<ExternalLink className="h-3.5 w-3.5" />} onClick={() => navigate(`/computers/${a.computerId}`)} title={`Mở máy ${a.computerName} (chỉ số, tiến trình, điều khiển)`}>
                          Mở máy
                        </Button>
                      )}
                    </span>
                  )}
                  {open && (
                    <span className="mt-1.5 flex items-center gap-1.5 text-xs text-muted">
                      {snoozed ? (
                        <>
                          <BellOff className="h-3 w-3" />
                          <button type="button" className="link" onClick={() => unsnooze(a.computerId)}>
                            Bỏ tạm hoãn
                          </button>
                        </>
                      ) : (
                        <select
                          className="h-7 rounded-md border border-line bg-surface2 px-1.5 text-xs text-muted hover:text-ink"
                          aria-label={`Tạm hoãn cảnh báo của ${a.computerName}`}
                          title="Tạm hoãn: không báo chuông / thông báo cho máy này trong khoảng đã chọn"
                          value=""
                          onChange={(e) => e.target.value && snooze(a.computerId, Number(e.target.value))}
                        >
                          <option value="">Tạm hoãn…</option>
                          {SNOOZE_CHOICES.map((m) => (
                            <option key={m} value={m}>
                              {m < 60 ? `${m} phút` : `${m / 60} giờ`}
                            </option>
                          ))}
                        </select>
                      )}
                    </span>
                  )}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
