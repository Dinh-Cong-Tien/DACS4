/** Biểu đồ đường nhỏ bằng SVG thuần (không cần thư viện). */
export function Sparkline({ values, max = 100, width = 96, height = 28, tone = 'accent' }: { values: number[]; max?: number; width?: number; height?: number; tone?: 'accent' | 'warn' | 'crit' }) {
  if (values.length < 2) return <svg width={width} height={height} aria-hidden="true" />
  const step = width / (values.length - 1)
  const pts = values.map((v, i) => `${(i * step).toFixed(1)},${(height - (Math.max(0, Math.min(max, v)) / max) * (height - 2) - 1).toFixed(1)}`).join(' ')
  return (
    <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} aria-hidden="true" className={`text-${tone}`}>
      <polyline points={pts} fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" strokeLinecap="round" />
    </svg>
  )
}
