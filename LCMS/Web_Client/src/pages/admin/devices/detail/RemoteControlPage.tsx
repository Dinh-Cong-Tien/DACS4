import { ControlSurface } from '../../../../components/control/ControlSurface'
import { useDeviceCtx } from './DeviceDetailLayout'

export function RemoteControlPage() {
  const { device } = useDeviceCtx()
  const reason = !device.enabled ? 'Thiết bị đang bị vô hiệu hóa.' : device.status !== 'ONLINE' ? 'Thiết bị đang offline — chưa thể điều khiển.' : undefined
  return <ControlSurface deviceId={device.id} deviceCode={device.deviceCode} disabledReason={reason} />
}
