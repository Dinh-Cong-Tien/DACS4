import { Badge } from '../../../../components/common/Badge'
import { Card } from '../../../../components/common/Card'
import { LockPanel } from '../../../../components/lockdown/LockPanel'
import { useDeviceCtx } from './DeviceDetailLayout'

export function LockdownPage() {
  const { device, reload } = useDeviceCtx()
  return (
    <div className="grid gap-4 lg:grid-cols-3">
      <Card title="Trạng thái khóa">
        <div className="space-y-3 text-sm">
          <div className="flex items-center justify-between"><span className="text-muted">Hiện tại</span><Badge tone={device.locked ? 'warn' : 'ok'} dot>{device.locked ? 'Đang bị khóa' : 'Mở'}</Badge></div>
          <div className="flex items-center justify-between"><span className="text-muted">Thiết bị</span><Badge tone={device.status === 'ONLINE' ? 'ok' : 'muted'} dot>{device.status === 'ONLINE' ? 'Online' : 'Offline'}</Badge></div>
          <p className="border-t border-line pt-3 text-xs text-muted">
            Agent hiển thị màn hình khóa (kiosk) do chính Agent quản lý — không vô hiệu hóa cơ chế bảo mật của hệ điều hành.
            Có fail-safe: Agent tự mở khóa nếu mất kết nối máy chủ quá thời gian cấu hình hoặc khóa quá lâu.
          </p>
        </div>
      </Card>
      <Card title="Khóa / Mở khóa máy này" className="lg:col-span-2">
        <LockPanel spec={{ scope: 'DEVICE', deviceId: device.id }} label={device.deviceCode} onDone={() => void reload()} />
      </Card>
    </div>
  )
}
