import { ALERT_STATUS_LABEL, ALERT_STATUS_TONE, SEVERITY_LABEL, SEVERITY_TONE } from '../../constants'
import type { AlertStatus, Severity } from '../../types'
import { Badge } from '../common/Badge'

export function SeverityBadge({ severity, size }: { severity: Severity; size?: 'sm' | 'md' }) {
  return <Badge tone={SEVERITY_TONE[severity]} solid={severity === 'CRITICAL'} size={size}>{SEVERITY_LABEL[severity]}</Badge>
}

export function AlertStatusBadge({ status, size }: { status: AlertStatus; size?: 'sm' | 'md' }) {
  return <Badge tone={ALERT_STATUS_TONE[status]} dot pulse={status === 'OPEN'} size={size}>{ALERT_STATUS_LABEL[status]}</Badge>
}
