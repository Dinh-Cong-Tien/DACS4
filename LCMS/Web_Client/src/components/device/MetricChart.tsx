import { Area, AreaChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import type { MetricPoint } from '../../types'
import { formatBytes, formatTime } from '../../utils/format'

export interface Series {
  key: keyof MetricPoint
  label: string
  color: string
}

/** Biểu đồ vùng theo thời gian. unit = 'pct' (0–100) hoặc 'rate' (bytes/giây). */
export function MetricChart({ data, series, unit = 'pct', height = 220 }: { data: MetricPoint[]; series: Series[]; unit?: 'pct' | 'rate'; height?: number }) {
  const fmt = (v: number) => (unit === 'pct' ? `${Number(v).toFixed(1)}%` : `${formatBytes(Number(v))}/s`)
  return (
    <div className="text-muted" style={{ height }}>
      <ResponsiveContainer width="100%" height="100%">
        <AreaChart data={data} margin={{ top: 6, right: 8, left: 0, bottom: 0 }}>
          <defs>
            {series.map((s) => (
              <linearGradient key={s.key} id={`g-${s.key}`} x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor={s.color} stopOpacity={0.35} />
                <stop offset="100%" stopColor={s.color} stopOpacity={0} />
              </linearGradient>
            ))}
          </defs>
          <CartesianGrid stroke="currentColor" strokeOpacity={0.12} vertical={false} />
          <XAxis dataKey="timestamp" tickFormatter={(t) => formatTime(t as string)} tick={{ fill: 'currentColor', fontSize: 11 }} minTickGap={48} stroke="currentColor" strokeOpacity={0.2} />
          <YAxis
            domain={unit === 'pct' ? [0, 100] : [0, 'auto']}
            tickFormatter={(v) => (unit === 'pct' ? `${v}%` : formatBytes(Number(v), 0))}
            tick={{ fill: 'currentColor', fontSize: 11 }}
            width={unit === 'pct' ? 40 : 64}
            stroke="currentColor"
            strokeOpacity={0.2}
          />
          <Tooltip
            contentStyle={{ background: 'rgb(var(--surface))', border: '1px solid rgb(var(--line))', borderRadius: 8, fontSize: 12 }}
            labelStyle={{ color: 'rgb(var(--muted))' }}
            labelFormatter={(t) => formatTime(t as string)}
            formatter={(v: number, name: string) => [fmt(v), name]}
          />
          {series.map((s) => (
            <Area key={s.key} type="monotone" dataKey={s.key} name={s.label} stroke={s.color} strokeWidth={2} fill={`url(#g-${s.key})`} isAnimationActive={false} dot={false} />
          ))}
        </AreaChart>
      </ResponsiveContainer>
    </div>
  )
}
