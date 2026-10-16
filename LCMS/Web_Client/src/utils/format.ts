export function formatBytes(n?: number | null, digits = 1): string {
  if (n == null || !isFinite(n)) return '—'
  const units = ['B', 'KB', 'MB', 'GB', 'TB']
  let v = Math.max(0, n)
  let i = 0
  while (v >= 1024 && i < units.length - 1) {
    v /= 1024
    i++
  }
  return `${v.toFixed(i === 0 ? 0 : digits)} ${units[i]}`
}

export function formatRate(bytesPerSec?: number | null): string {
  if (bytesPerSec == null) return '—'
  return `${formatBytes(bytesPerSec)}/s`
}

export function formatPct(n?: number | null, digits = 0): string {
  if (n == null || !isFinite(n)) return '—'
  return `${n.toFixed(digits)}%`
}

export function formatUptime(seconds?: number | null): string {
  if (seconds == null || seconds < 0) return '—'
  const d = Math.floor(seconds / 86400)
  const h = Math.floor((seconds % 86400) / 3600)
  const m = Math.floor((seconds % 3600) / 60)
  if (d > 0) return `${d} ngày ${h} giờ`
  if (h > 0) return `${h} giờ ${m} phút`
  return `${m} phút`
}

export function formatDateTime(iso?: string | null): string {
  if (!iso) return '—'
  const d = new Date(iso)
  if (isNaN(d.getTime())) return '—'
  return d.toLocaleString('vi-VN', { hour12: false })
}

export function formatTime(iso?: string | null): string {
  if (!iso) return '—'
  const d = new Date(iso)
  if (isNaN(d.getTime())) return '—'
  return d.toLocaleTimeString('vi-VN', { hour12: false })
}

export function timeAgo(iso?: string | null): string {
  if (!iso) return '—'
  const t = new Date(iso).getTime()
  if (isNaN(t)) return '—'
  const s = Math.max(0, Math.floor((Date.now() - t) / 1000))
  if (s < 5) return 'vừa xong'
  if (s < 60) return `${s} giây trước`
  if (s < 3600) return `${Math.floor(s / 60)} phút trước`
  if (s < 86400) return `${Math.floor(s / 3600)} giờ trước`
  return `${Math.floor(s / 86400)} ngày trước`
}

export function initials(name?: string | null): string {
  if (!name) return '?'
  const parts = name.trim().split(/\s+/)
  const last = parts[parts.length - 1] ?? ''
  const first = parts[0] ?? ''
  return ((parts.length > 1 ? first[0] : '') + (last[0] ?? '')).toUpperCase() || '?'
}

/** Màu thanh tài nguyên theo mức sử dụng. */
export function usageTone(pct?: number | null): 'ok' | 'warn' | 'crit' {
  if (pct == null) return 'ok'
  if (pct >= 90) return 'crit'
  if (pct >= 75) return 'warn'
  return 'ok'
}
