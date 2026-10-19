import { useNavigate } from 'react-router-dom'
import { Button } from '../../../../components/common/Button'
import { Card } from '../../../../components/common/Card'
import { EmptyState } from '../../../../components/common/EmptyState'
import { ScreenViewer } from '../../../../components/screen/ScreenViewer'
import { useDeviceCtx } from './DeviceDetailLayout'

export function RemoteViewPage() {
  const { device } = useDeviceCtx()
  const nav = useNavigate()
  if (!device.enabled) {
    return <Card><EmptyState icon="power" title="Thiết bị đang bị vô hiệu hóa" hint="Kích hoạt lại thiết bị ở trang Thiết bị để xem màn hình." action={<Button size="sm" onClick={() => nav('/admin/devices')}>Tới trang Thiết bị</Button>} /></Card>
  }
  if (device.status !== 'ONLINE') {
    return <Card><EmptyState icon="wifiOff" title="Thiết bị đang offline" hint="Không thể xem màn hình cho tới khi Agent kết nối lại với máy chủ." /></Card>
  }
  return (
    <div className="space-y-3">
      <ScreenViewer deviceId={device.id} toolbarExtra={<Button size="sm" variant="soft" icon="mouse" onClick={() => nav(`/admin/devices/${device.id}/control`)}>Điều khiển</Button>} />
      <p className="text-xs text-muted">Chế độ Focus View: ảnh độ phân giải cao, FPS theo Cài đặt hệ thống. Phiên xem được ghi vào nhật ký.</p>
    </div>
  )
}
