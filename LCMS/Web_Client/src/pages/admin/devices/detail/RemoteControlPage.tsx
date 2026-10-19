import { Callout } from '../../../../components/common/Callout'
import { ControlSurface } from '../../../../components/control/ControlSurface'
import { useDeviceCtx } from './DeviceDetailLayout'

export function RemoteControlPage() {
  const { device } = useDeviceCtx()
  const reason = !device.enabled ? 'Thiết bị đang bị vô hiệu hóa.' : device.status !== 'ONLINE' ? 'Thiết bị đang offline — chưa thể điều khiển.' : undefined
  return (
    <div className="space-y-4">
      <ControlSurface deviceId={device.id} deviceCode={device.deviceCode} disabledReason={reason} />
      <Callout tone="info" compact>
        Sự kiện chuột và bàn phím được gửi qua WebSocket tới máy chủ, sau đó chuyển tiếp tới Agent bằng giao thức TCP. Mọi phiên điều khiển đều được ghi vào nhật ký.
      </Callout>
    </div>
  )
}
