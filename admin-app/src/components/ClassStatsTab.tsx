// v1.13 (docs/03 Mục 18.4, docs/06 Mục 11): tab "Thống kê" của lớp – cột tỉ lệ chuyên cần theo buổi (ngưỡng 80 %),
// cột điểm TB từng bài kiểm tra, cột chồng sự kiện theo buổi, thẻ tổng. SVG tự vẽ – không thêm thư viện.
import { AlertTriangle, BarChart3, CalendarCheck, Percent, ShieldAlert } from 'lucide-react';
import type { ClassAttendance, ClassStats } from '../api/types';
import { fmtRate } from '../lib/classAttendance';
import { EVENT_SERIES, RATE_THRESHOLD_PCT, attendanceRateBars, eventStacks, examScoreBars, niceMax, statsSummary, ticks, type Bar, type StackedBar } from '../lib/classCharts';
import { useTerms } from '../store/termsStore';
import { Card, Empty, ErrorState, Loading, StatCard } from './ui';

const H = 200;
const PAD = { top: 12, right: 12, bottom: 34, left: 36 };
const TONE_FILL: Record<Bar['tone'], string> = {
  ok: 'rgb(var(--ok))',
  warn: 'rgb(var(--warn))',
  crit: 'rgb(var(--crit))',
  accent: 'rgb(var(--accent))',
  muted: 'rgb(var(--muted) / 0.35)',
};

function Axis({ max, width, fmt }: { max: number; width: number; fmt: (v: number) => string }) {
  const plotH = H - PAD.top - PAD.bottom;
  return (
    <g>
      {ticks(max).map((t) => {
        const y = PAD.top + plotH - (t / max) * plotH;
        return (
          <g key={t}>
            <line x1={PAD.left} x2={width - PAD.right} y1={y} y2={y} stroke="rgb(var(--line))" strokeWidth={1} />
            <text x={PAD.left - 6} y={y + 3} textAnchor="end" fontSize={10} fill="rgb(var(--muted))">
              {fmt(t)}
            </text>
          </g>
        );
      })}
    </g>
  );
}

/** Biểu đồ cột dọc; `threshold` → đường kẻ ngang nét đứt. */
function BarChart({ bars, max, threshold, fmt, label }: { bars: Bar[]; max: number; threshold?: number; fmt: (v: number) => string; label: string }) {
  const slot = Math.max(28, Math.min(64, 640 / Math.max(1, bars.length)));
  const width = PAD.left + PAD.right + slot * bars.length;
  const plotH = H - PAD.top - PAD.bottom;
  const y = (v: number) => PAD.top + plotH - (Math.min(v, max) / max) * plotH;
  const bw = Math.min(28, slot * 0.6);
  return (
    <div className="overflow-x-auto">
      <svg width={width} height={H} role="img" aria-label={label} className="block">
        <Axis max={max} width={width} fmt={fmt} />
        {bars.map((b, i) => {
          const cx = PAD.left + slot * i + slot / 2;
          return (
            <g key={b.key}>
              <title>{b.title}</title>
              {b.value != null ? (
                <rect x={cx - bw / 2} y={y(b.value)} width={bw} height={Math.max(1, PAD.top + plotH - y(b.value))} rx={3} fill={TONE_FILL[b.tone]} />
              ) : (
                <text x={cx} y={PAD.top + plotH - 4} textAnchor="middle" fontSize={10} fill="rgb(var(--muted))">
                  –
                </text>
              )}
              <text x={cx} y={H - PAD.bottom + 14} textAnchor="middle" fontSize={10} fill="rgb(var(--muted))">
                {b.label}
              </text>
            </g>
          );
        })}
        {threshold != null && (
          <g>
            <line x1={PAD.left} x2={width - PAD.right} y1={y(threshold)} y2={y(threshold)} stroke="rgb(var(--crit))" strokeWidth={1.5} strokeDasharray="5 4" />
            <text x={width - PAD.right} y={y(threshold) - 4} textAnchor="end" fontSize={10} fontWeight={600} fill="rgb(var(--crit))">
              Ngưỡng {fmt(threshold)}
            </text>
          </g>
        )}
      </svg>
    </div>
  );
}

function StackedChart({ stacks, label }: { stacks: StackedBar[]; label: string }) {
  const max = niceMax(Math.max(1, ...stacks.map((s) => s.total)));
  const slot = Math.max(28, Math.min(64, 640 / Math.max(1, stacks.length)));
  const width = PAD.left + PAD.right + slot * stacks.length;
  const plotH = H - PAD.top - PAD.bottom;
  const bw = Math.min(28, slot * 0.6);
  return (
    <div>
      <div className="overflow-x-auto">
        <svg width={width} height={H} role="img" aria-label={label} className="block">
          <Axis max={max} width={width} fmt={(v) => String(v)} />
          {stacks.map((s, i) => {
            const cx = PAD.left + slot * i + slot / 2;
            let acc = 0;
            return (
              <g key={s.key}>
                <title>{s.title}</title>
                {s.segments.map((seg) => {
                  if (!seg.value) return null;
                  const h = (seg.value / max) * plotH;
                  const yTop = PAD.top + plotH - ((acc + seg.value) / max) * plotH;
                  acc += seg.value;
                  return <rect key={seg.key} x={cx - bw / 2} y={yTop} width={bw} height={Math.max(1, h)} fill={EVENT_SERIES.find((x) => x.key === seg.key)?.color} />;
                })}
                <text x={cx} y={H - PAD.bottom + 14} textAnchor="middle" fontSize={10} fill="rgb(var(--muted))">
                  {s.label}
                </text>
              </g>
            );
          })}
        </svg>
      </div>
      <div className="mt-1 flex flex-wrap gap-3 text-2xs text-muted">
        {EVENT_SERIES.map((x) => (
          <span key={x.key} className="inline-flex items-center gap-1">
            <span className="h-2.5 w-2.5 rounded-sm" style={{ background: x.color }} />
            {x.label}
          </span>
        ))}
      </div>
    </div>
  );
}

export function ClassStatsTab({ stats, error, attendance, onRetry }: { stats: ClassStats | null; error: string | null; attendance: ClassAttendance | null; onRetry: () => void }) {
  const tm = useTerms();
  if (error && !stats) return <ErrorState title="Không tải được thống kê" message={error} onRetry={onRetry} />;
  if (!stats) return <Loading text="Đang tải thống kê..." />;
  const sessions = stats.sessions ?? [];
  if (!sessions.length)
    return (
      <Empty icon={<BarChart3 />} title={`Lớp chưa có ${tm.session} nào`}>
        Biểu đồ hiện sau khi lớp có {tm.session} đầu tiên.
      </Empty>
    );
  const sum = statsSummary(sessions, attendance);
  const rate = attendanceRateBars(sessions);
  const scores = examScoreBars(sessions);
  const stacks = eventStacks(sessions);
  return (
    <div className="space-y-4 p-4">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatCard label={`Số ${tm.session}`} value={sum.sessions} icon={<CalendarCheck className="h-4 w-4" />} hint={`${sessions.length} ${tm.session} gần nhất`} />
        <StatCard
          label="Tỉ lệ chuyên cần TB"
          value={fmtRate(sum.avgRate)}
          icon={<Percent className="h-4 w-4" />}
          tone={sum.avgRate != null && sum.avgRate < 0.8 ? 'warn' : 'ok'}
          hint={`Ngưỡng ${RATE_THRESHOLD_PCT}%`}
        />
        <StatCard
          label="Người cần chú ý"
          value={sum.atRisk ?? '—'}
          icon={<AlertTriangle className="h-4 w-4" />}
          tone={sum.atRisk ? 'crit' : 'muted'}
          hint="Vắng ≥ 3 buổi hoặc tỉ lệ < 80%"
        />
        <StatCard label="Sự kiện" value={sum.events} icon={<ShieldAlert className="h-4 w-4" />} tone={sum.events ? 'warn' : 'muted'} hint="Vi phạm, chặn ứng dụng, giơ tay, tin nhắn" />
      </div>
      <div className="grid gap-4 xl:grid-cols-2">
        <Card title="Tỉ lệ chuyên cần theo buổi" subtitle="(Có mặt + trễ) / (sĩ số − vắng có phép) · cột vàng = dưới ngưỡng 80%" icon={<Percent className="h-4 w-4" />}>
          <BarChart bars={rate} max={100} threshold={RATE_THRESHOLD_PCT} fmt={(v) => `${v}%`} label="Tỉ lệ chuyên cần theo buổi" />
        </Card>
        <Card title={`Điểm trung bình từng ${tm.exam}`} subtitle="Thang 10 · chỉ tính bài đã nộp" icon={<BarChart3 className="h-4 w-4" />}>
          {scores.length ? (
            <BarChart bars={scores} max={10} fmt={(v) => String(v)} label={`Điểm trung bình từng ${tm.exam}`} />
          ) : (
            <Empty compact title={`Chưa có ${tm.exam} nào`}>
              {tm.Exam} của phòng bắt đầu trong thời gian một {tm.session} của lớp sẽ hiện ở đây.
            </Empty>
          )}
        </Card>
      </div>
      <Card title="Sự kiện theo buổi" subtitle="Vi phạm thi, ứng dụng bị chặn, giơ tay, tin nhắn của người dùng" icon={<ShieldAlert className="h-4 w-4" />}>
        <StackedChart stacks={stacks} label="Sự kiện theo buổi" />
      </Card>
    </div>
  );
}
