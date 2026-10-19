import { useId } from 'react'

/** Biểu đồ đường nhỏ bằng SVG thuần (không cần thư viện). */
export function Sparkline({ values, max = 100, width = 96, height = 28, tone = 'accent', area = true }: {
  values: number[]
  max?: number
  width?: number
  height?: number
  tone?: 'accent' | 'warn' | 'crit' | 'ok' | 'info'
  area?: boolean
}) {
  const id = useId()
  if (values.length < 2) return <svg width={width} height={height} aria-hidden="true" />
  const step = width / (values.length - 1)
  const pts = values.map((v, i) => [i * step, height - (Math.max(0, Math.min(max, v)) / max) * (height - 3) - 1.5] as const)
  const line = pts.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join(' ')
  const fill = `M0,${height} L${line.replace(/ /g, ' L')} L${width},${height} Z`
  return (
    <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} aria-hidden="true" className={`text-${tone} shrink-0`}>
      <defs>
        <linearGradient id={id} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="currentColor" stopOpacity="0.35" />
          <stop offset="100%" stopColor="currentColor" stopOpacity="0" />
        </linearGradient>
      </defs>
      {area && <path d={fill} fill={`url(#${id})`} />}
      <polyline points={line} fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" strokeLinecap="round" />
    </svg>
  )
}
