import { useEffect, useState } from 'react'
import { Area, AreaChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import type { MetricPoint } from '../../types'
import { formatBytes, formatDateTime, formatTime } from '../../utils/format'
import { EmptyState } from '../common/EmptyState'

export type ChartTone = 'accent' | 'info' | 'ok' | 'warn' | 'crit'

export interface Series {
  key: keyof MetricPoint
  label: string
  /** Mã màu hex hoặc tên token theme (accent / info / ok / warn / crit). */
  color: string | ChartTone
}

const TOKENS: ChartTone[] = ['accent', 'info', 'ok', 'warn', 'crit']

/** Đọc màu từ CSS variables để biểu đồ đổi theo giao diện sáng/tối. */
function useThemeColors(): Record<ChartTone, string> {
  const read = () => {
    const cs = getComputedStyle(document.documentElement)
    return Object.fromEntries(TOKENS.map((t) => [t, `rgb(${cs.getPropertyValue(`--${t}`).trim() || '96 139 255'})`])) as Record<ChartTone, string>
  }
  const [colors, setColors] = useState(read)
  useEffect(() => {
    const obs = new MutationObserver(() => setColors(read()))
    obs.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] })
    return () => obs.disconnect()
  }, [])
  return colors
}

/** Biểu đồ vùng theo thời gian. unit = 'pct' (0–100) hoặc 'rate' (bytes/giây). */
export function MetricChart({ data, series, unit = 'pct', height = 220, legend = true }: { data: MetricPoint[]; series: Series[]; unit?: 'pct' | 'rate'; height?: number; legend?: boolean }) {
  const theme = useThemeColors()
  const color = (c: string) => (TOKENS.includes(c as ChartTone) ? theme[c as ChartTone] : c)
  const fmt = (v: number) => (unit === 'pct' ? `${Number(v).toFixed(1)}%` : `${formatBytes(Number(v))}/s`)
  const last = data[data.length - 1]

  if (data.length < 2) {
    return (
      <div style={{ height }} className="grid place-items-center">
        <EmptyState icon="activity" title="Chưa đủ dữ liệu" hint="Biểu đồ hiển thị khi Agent gửi tối thiểu hai mẫu đo." compact />
      </div>
    )
  }

  return (
    <div>
      {legend && (
        <div className="mb-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs">
          {series.map((s) => (
            <span key={s.key} className="inline-flex items-center gap-1.5 text-muted">
              <span className="h-2 w-2 rounded-full" style={{ background: color(s.color) }} />
              {s.label}
              {last && <span className="num font-semibold text-ink">{fmt(Number(last[s.key] ?? 0))}</span>}
            </span>
          ))}
        </div>
      )}
      <div className="text-muted" style={{ height }}>
        <ResponsiveContainer width="100%" height="100%">
          <AreaChart data={data} margin={{ top: 6, right: 8, left: 0, bottom: 0 }}>
            <defs>
              {series.map((s) => (
                <linearGradient key={s.key} id={`g-${s.key}`} x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor={color(s.color)} stopOpacity={0.32} />
                  <stop offset="100%" stopColor={color(s.color)} stopOpacity={0} />
                </linearGradient>
              ))}
            </defs>
            <CartesianGrid stroke="currentColor" strokeOpacity={0.1} strokeDasharray="3 3" vertical={false} />
            <XAxis dataKey="timestamp" tickFormatter={(t) => formatTime(t as string)} tick={{ fill: 'currentColor', fontSize: 11 }} minTickGap={48} stroke="currentColor" strokeOpacity={0.15} tickLine={false} />
            <YAxis
              domain={unit === 'pct' ? [0, 100] : [0, 'auto']}
              tickFormatter={(v) => (unit === 'pct' ? `${v}%` : formatBytes(Number(v), 0))}
              tick={{ fill: 'currentColor', fontSize: 11 }}
              width={unit === 'pct' ? 40 : 64}
              stroke="currentColor"
              strokeOpacity={0.15}
              tickLine={false}
              axisLine={false}
            />
            <Tooltip
              cursor={{ stroke: 'currentColor', strokeOpacity: 0.25, strokeDasharray: '3 3' }}
              contentStyle={{ background: 'rgb(var(--surface))', border: '1px solid rgb(var(--line))', borderRadius: 12, fontSize: 12, padding: '8px 12px', color: 'rgb(var(--ink))' }}
              labelStyle={{ color: 'rgb(var(--muted))', marginBottom: 4 }}
              itemStyle={{ padding: 0 }}
              labelFormatter={(t) => formatDateTime(t as string)}
              formatter={(v: number, name: string) => [fmt(v), name]}
            />
            {series.map((s) => (
              <Area key={s.key} type="monotone" dataKey={s.key} name={s.label} stroke={color(s.color)} strokeWidth={2} fill={`url(#g-${s.key})`} isAnimationActive={false} dot={false} activeDot={{ r: 4, strokeWidth: 0 }} />
            ))}
          </AreaChart>
        </ResponsiveContainer>
      </div>
    </div>
  )
}
