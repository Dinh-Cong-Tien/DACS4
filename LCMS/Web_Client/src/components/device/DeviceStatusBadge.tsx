import { DEVICE_STATUS_LABEL, DEVICE_STATUS_TONE } from '../../constants'
import type { Device } from '../../types'
import { Badge } from '../common/Badge'
import { Icon } from '../common/Icon'

export function DeviceStatusBadge({ device }: { device: Pick<Device, 'status' | 'locked' | 'enabled'> }) {
  if (!device.enabled) return <Badge tone="muted"><Icon name="power" size={11} /> Vô hiệu hóa</Badge>
  return (
    <span className="inline-flex flex-wrap items-center gap-1.5">
      <Badge tone={DEVICE_STATUS_TONE[device.status]} dot pulse={device.status === 'ONLINE'}>{DEVICE_STATUS_LABEL[device.status]}</Badge>
      {device.locked && (
        <Badge tone="warn">
          <Icon name="lock" size={11} /> Đã khóa
        </Badge>
      )}
    </span>
  )
}
