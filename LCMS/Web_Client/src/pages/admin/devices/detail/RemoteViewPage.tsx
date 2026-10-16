import { ScreenViewer } from '../../../../components/screen/ScreenViewer'
import { EmptyState } from '../../../../components/common/EmptyState'
import { Card } from '../../../../components/common/Card'
import { useDeviceCtx } from './DeviceDetailLayout'

export function RemoteViewPage() {
  const { device } = useDeviceCtx()
  if (device.status !== 'ONLINE' || !device.enabled) {
    return <Card><EmptyState icon="monitor" title="Không thể xem màn hình" hint="Thiết bị đang offline hoặc bị vô hiệu hóa." /></Card>
  }
  return <ScreenViewer deviceId={device.id} />
}
