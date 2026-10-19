import { Badge } from '../../../../components/common/Badge'
import { Callout } from '../../../../components/common/Callout'
import { Card } from '../../../../components/common/Card'
import { DL, DLRow } from '../../../../components/common/DescriptionList'
import { Icon } from '../../../../components/common/Icon'
import { LockPanel } from '../../../../components/lockdown/LockPanel'
import { cx } from '../../../../utils/cx'
import { timeAgo } from '../../../../utils/format'
import { useDeviceCtx } from './DeviceDetailLayout'

export function LockdownPage() {
  const { device, reload } = useDeviceCtx()
  const online = device.status === 'ONLINE'
  return (
    <div className="grid gap-4 lg:grid-cols-3">
      <Card title="Trạng thái khóa" icon="shield">
        <div className="mb-4 flex items-center gap-4 rounded-xl border border-line bg-surface2/60 p-4">
          <span className={cx('grid h-14 w-14 shrink-0 place-items-center rounded-2xl', device.locked ? 'bg-warn/[0.14] text-warn' : 'bg-ok/[0.14] text-ok')}>
            <Icon name={device.locked ? 'lock' : 'unlock'} size={26} />
          </span>
          <div>
            <div className="text-base font-semibold">{device.locked ? 'Máy đang bị khóa' : 'Máy đang mở'}</div>
            <div className="text-xs text-muted">{device.locked ? 'Người dùng tại máy không thể thao tác' : 'Người dùng có thể sử dụng bình thường'}</div>
          </div>
        </div>
        <DL>
          <DLRow label="Thiết bị" mono={false}><Badge tone={online ? 'ok' : 'muted'} dot pulse={online}>{online ? 'Online' : 'Offline'}</Badge></DLRow>
          <DLRow label="Agent" mono={false}><Badge tone={device.connected ? 'ok' : 'muted'} dot>{device.connected ? 'Đã kết nối' : 'Chưa kết nối'}</Badge></DLRow>
          <DLRow label="Heartbeat cuối">{timeAgo(device.lastHeartbeat)}</DLRow>
        </DL>
      </Card>
      <div className="space-y-4 lg:col-span-2">
        {!online && <Callout tone="warn" compact title="Thiết bị đang offline">Lệnh sẽ thất bại cho tới khi Agent kết nối lại với máy chủ.</Callout>}
        <Card title={`Khóa / mở khóa ${device.deviceCode}`} icon="lock" subtitle="Lệnh được gửi tới Agent qua kết nối TCP và ghi vào nhật ký">
          <LockPanel spec={{ scope: 'DEVICE', deviceId: device.id }} label={device.deviceCode} onDone={() => void reload()} />
        </Card>
        <Callout tone="info" title="Cơ chế an toàn (fail-safe)">
          Agent hiển thị màn hình khóa dạng kiosk do chính Agent quản lý, không can thiệp vào cơ chế bảo mật của hệ điều hành.
          Agent tự mở khóa nếu mất kết nối máy chủ quá thời gian cấu hình hoặc khóa vượt quá thời gian tối đa trong <b>Cài đặt hệ thống</b>.
        </Callout>
      </div>
    </div>
  )
}
