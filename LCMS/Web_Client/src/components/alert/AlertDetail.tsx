import type { ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { SEVERITY_TONE } from '../../constants'
import type { Alert } from '../../types'
import { cx } from '../../utils/cx'
import { formatDateTime, timeAgo } from '../../utils/format'
import { Card } from '../common/Card'
import { DL, DLRow } from '../common/DescriptionList'
import { Icon } from '../common/Icon'
import { AlertStatusBadge, SeverityBadge } from './SeverityBadge'

const HERO: Record<string, string> = { crit: 'from-crit/[0.14] text-crit', warn: 'from-warn/[0.14] text-warn', info: 'from-info/[0.14] text-info', ok: 'from-ok/[0.14] text-ok', accent: 'from-accent/[0.14] text-accent', muted: 'from-muted/[0.14] text-muted' }

function Step({ label, at, done, last }: { label: string; at?: string | null; done: boolean; last?: boolean }) {
  return (
    <li className="relative flex gap-3 pb-5 last:pb-0">
      {!last && <span className={cx('absolute left-[9px] top-5 h-full w-px', done ? 'bg-accent/50' : 'bg-line')} aria-hidden="true" />}
      <span className={cx('relative z-10 grid h-5 w-5 shrink-0 place-items-center rounded-full border-2', done ? 'border-accent bg-accent text-accent-ink' : 'border-line-strong bg-surface text-transparent')}>
        <Icon name="check" size={11} strokeWidth={3} />
      </span>
      <div className="min-w-0">
        <div className={cx('text-sm font-medium', !done && 'text-muted')}>{label}</div>
        <div className="num text-xs text-muted">{at ? `${formatDateTime(at)} · ${timeAgo(at)}` : 'Chưa thực hiện'}</div>
      </div>
    </li>
  )
}

/** Nội dung chi tiết một cảnh báo — dùng chung cho ADMIN và USER. */
export function AlertDetail({ alert: a, devicePath, extra }: { alert: Alert; devicePath: string; extra?: ReactNode }) {
  const tone = SEVERITY_TONE[a.severity]
  return (
    <div className="grid gap-4 lg:grid-cols-3">
      <div className="space-y-4 lg:col-span-2">
        <Card>
          <div className="flex items-start gap-4">
            <span className={cx('grid h-12 w-12 shrink-0 place-items-center rounded-2xl bg-gradient-to-br to-transparent', HERO[tone])}>
              <Icon name="alert" size={22} />
            </span>
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2">
                <SeverityBadge severity={a.severity} />
                <AlertStatusBadge status={a.status} />
                <span className="num text-xs text-muted">#{a.id}</span>
              </div>
              <p className="mt-3 text-sm leading-relaxed text-ink/90">{a.message}</p>
              {a.value != null && (
                <div className="mt-3 inline-flex items-center gap-2 rounded-lg border border-line bg-surface2 px-3 py-1.5 text-xs text-muted">
                  Giá trị đo được <span className="num text-sm font-bold text-ink">{a.value}</span>
                </div>
              )}
            </div>
          </div>
        </Card>
        {extra}
      </div>
      <div className="space-y-4">
        <Card title="Thiết bị" icon="monitor">
          <Link to={devicePath} className="group flex items-center justify-between gap-3 rounded-xl border border-line bg-surface2/60 px-4 py-3 transition hover:border-accent/50">
            <span className="min-w-0">
              <span className="num block truncate font-semibold group-hover:text-accent">{a.deviceCode}</span>
              <span className="block truncate text-xs text-muted">{a.hostname || 'Mở trang thiết bị'}</span>
            </span>
            <Icon name="arrowRight" size={16} className="shrink-0 text-muted transition group-hover:text-accent" />
          </Link>
        </Card>
        <Card title="Tiến trình xử lý" icon="activity">
          <ol>
            <Step label="Phát sinh" at={a.createdAt} done />
            <Step label="Đã xác nhận" at={a.acknowledgedAt} done={!!a.acknowledgedAt || a.status === 'RESOLVED'} />
            <Step label="Đã giải quyết" at={a.resolvedAt} done={a.status === 'RESOLVED'} last />
          </ol>
        </Card>
        <Card title="Thông tin" icon="info">
          <DL>
            <DLRow label="Mã cảnh báo">#{a.id}</DLRow>
            <DLRow label="Quy tắc">{a.ruleId ? `#${a.ruleId}` : 'Hệ thống'}</DLRow>
            <DLRow label="Phát sinh">{formatDateTime(a.createdAt)}</DLRow>
          </DL>
        </Card>
      </div>
    </div>
  )
}
