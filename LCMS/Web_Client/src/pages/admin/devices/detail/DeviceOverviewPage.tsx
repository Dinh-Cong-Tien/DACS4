import { useEffect } from 'react'
import { useNavigate } from 'react-router-dom'
import { Badge } from '../../../../components/common/Badge'
import { Button } from '../../../../components/common/Button'
import { Callout } from '../../../../components/common/Callout'
import { Card } from '../../../../components/common/Card'
import { TBody, TableWrap, THead } from '../../../../components/common/DataTable'
import { EmptyState } from '../../../../components/common/EmptyState'
import { Icon } from '../../../../components/common/Icon'
import { DeviceInfoList } from '../../../../components/device/DeviceInfoList'
import { ResourceTiles } from '../../../../components/device/ResourceTiles'
import { useApi } from '../../../../hooks/useApi'
import { deviceApi } from '../../../../services/api/deviceApi'
import { formatDateTime, timeAgo } from '../../../../utils/format'
import { useDeviceCtx } from './DeviceDetailLayout'

export function DeviceOverviewPage() {
  const { device } = useDeviceCtx()
  const nav = useNavigate()
  const m = device.metric
  const online = device.status === 'ONLINE'
  const history = useApi(() => deviceApi.viewHistory(device.id), [device.id])
  useEffect(() => {
    void deviceApi.viewed(device.id).catch(() => undefined)
  }, [device.id])
  const b = `/admin/devices/${device.id}`

  return (
    <div className="space-y-4">
      {!device.enabled && <Callout tone="warn" title="Thiết bị đang bị vô hiệu hóa">Agent sẽ bị từ chối kết nối cho tới khi bạn kích hoạt lại ở trang Thiết bị.</Callout>}
      {device.enabled && !online && <Callout tone="info" compact>Thiết bị đang {device.status === 'TIMEOUT' ? 'mất tín hiệu' : 'offline'}{device.lastSeen ? ` · hoạt động cuối ${timeAgo(device.lastSeen)}` : ''}. Số liệu bên dưới là lần ghi nhận cuối.</Callout>}
      {device.lastError && <Callout tone="crit" title="Lỗi Agent gần nhất" compact>{device.lastError}</Callout>}

      <div className="grid gap-4 lg:grid-cols-3">
        <div className="space-y-4 lg:col-span-2">
          <Card title="Tài nguyên hiện tại" icon="activity" subtitle={m?.timestamp ? `Cập nhật ${timeAgo(m.timestamp)}` : 'Chưa có số liệu'} actions={<Button size="sm" variant="ghost" icon="activity" onClick={() => nav(`${b}/monitoring`)}>Xem biểu đồ</Button>}>
            <ResourceTiles metric={m} offline={!online} />
          </Card>
          <Card title="Thao tác nhanh" icon="zap">
            <div className="grid gap-3 sm:grid-cols-2 2xl:grid-cols-4">
              {[
                { to: `${b}/view`, icon: 'eye', label: 'Xem màn hình', sub: 'Focus View, FPS cao', disabled: !online },
                { to: `${b}/control`, icon: 'mouse', label: 'Điều khiển từ xa', sub: 'Chuột & bàn phím', disabled: !online },
                { to: `${b}/lockdown`, icon: device.locked ? 'unlock' : 'lock', label: device.locked ? 'Mở khóa máy' : 'Khóa máy', sub: device.locked ? 'Đang bị khóa' : 'Hiện màn hình khóa' },
                { to: `${b}/processes`, icon: 'list', label: 'Process', sub: 'Tiến trình đang chạy', disabled: !online },
              ].map((a) => (
                <button key={a.to} type="button" disabled={a.disabled} onClick={() => nav(a.to)} className="card card-hover flex items-center gap-3 p-3.5 text-left disabled:cursor-not-allowed disabled:opacity-50 disabled:hover:translate-y-0">
                  <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-accent/10 text-accent"><Icon name={a.icon as 'eye'} size={18} /></span>
                  <span className="min-w-0"><span className="block truncate text-sm font-semibold">{a.label}</span><span className="block truncate text-xs text-muted">{a.sub}</span></span>
                </button>
              ))}
            </div>
          </Card>
          <Card title="Lịch sử xem màn hình" icon="clock" bodyClassName="p-0" subtitle="Ai đã xem màn hình thiết bị này">
            {(history.data ?? []).length === 0 ? <EmptyState icon="eyeOff" title="Chưa có ai xem màn hình thiết bị này" compact /> : (
              <TableWrap minWidth={620}>
                <THead cols={['Người xem', 'Chế độ', 'Bắt đầu', 'Kết thúc', 'Trạng thái']} />
                <TBody>
                  {(history.data ?? []).map((h) => (
                    <tr key={h.id}>
                      <td className="td font-medium">{h.username}</td>
                      <td className="td"><Badge tone="muted" size="sm">{h.mode}</Badge></td>
                      <td className="td num whitespace-nowrap text-xs text-muted">{formatDateTime(h.startedAt)}</td>
                      <td className="td num whitespace-nowrap text-xs text-muted">{h.endedAt ? formatDateTime(h.endedAt) : '—'}</td>
                      <td className="td"><Badge tone={h.status === 'ACTIVE' ? 'ok' : h.status === 'FAILED' ? 'crit' : 'muted'} dot pulse={h.status === 'ACTIVE'} size="sm">{h.status}</Badge></td>
                    </tr>
                  ))}
                </TBody>
              </TableWrap>
            )}
          </Card>
        </div>
        <div className="space-y-4">
          <Card title="Thông tin thiết bị & Agent" icon="info">
            <DeviceInfoList device={device} />
          </Card>
          <Card title="Trạng thái" icon="shield">
            <div className="flex flex-wrap gap-2">
              <Badge tone={device.enabled ? 'ok' : 'muted'} dot>{device.enabled ? 'Đang kích hoạt' : 'Đã vô hiệu hóa'}</Badge>
              <Badge tone={device.locked ? 'warn' : 'muted'} dot><Icon name={device.locked ? 'lock' : 'unlock'} size={11} /> {device.locked ? 'Đang khóa' : 'Không khóa'}</Badge>
              <Badge tone={device.connected ? 'ok' : 'muted'} dot pulse={device.connected}>Agent {device.connected ? 'đã kết nối TCP' : 'chưa kết nối'}</Badge>
            </div>
          </Card>
        </div>
      </div>
    </div>
  )
}
