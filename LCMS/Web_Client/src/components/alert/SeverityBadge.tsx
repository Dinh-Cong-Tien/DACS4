import { ALERT_STATUS_LABEL, ALERT_STATUS_TONE, SEVERITY_LABEL, SEVERITY_TONE } from '../../constants'
import type { AlertStatus, Severity } from '../../types'
import { Badge } from '../common/Badge'

export function SeverityBadge({ severity }: { severity: Severity }) {
  return <Badge tone={SEVERITY_TONE[severity]}>{SEVERITY_LABEL[severity]}</Badge>
}

export function AlertStatusBadge({ status }: { status: AlertStatus }) {
  return <Badge tone={ALERT_STATUS_TONE[status]} dot>{ALERT_STATUS_LABEL[status]}</Badge>
}
