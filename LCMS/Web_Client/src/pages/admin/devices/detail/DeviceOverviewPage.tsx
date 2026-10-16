import { useEffect } from 'react'
import { Badge } from '../../../../components/common/Badge'
import { Card } from '../../../../components/common/Card'
import { ProgressBar } from '../../../../components/common/ProgressBar'
import { DeviceInfoList } from '../../../../components/device/DeviceInfoList'
import { TableWrap, THead } from '../../../../components/common/DataTable'
import { useApi } from '../../../../hooks/useApi'
import { deviceApi } from '../../../../services/api/deviceApi'
import { formatBytes, formatDateTime, formatRate } from '../../../../utils/format'
import { useDeviceCtx } from './DeviceDetailLayout'

export function DeviceOverviewPage() {
  const { device } = useDeviceCtx()
  const m = device.metric
  const history = useApi(() => deviceApi.viewHistory(device.id), [device.id])
  useEffect(() => {
    void deviceApi.viewed(device.id).catch(() => undefined)
  }, [device.id])

  return (
    <div className="grid gap-4 lg:grid-cols-3">
      <Card title="Thông tin thiết bị & Agent"><DeviceInfoList device={device} /></Card>
      <div className="space-y-4 lg:col-span-2">
        <Card title="Tài nguyên hiện tại">
          <div className="grid gap-5 sm:grid-cols-2">
            <ProgressBar value={m?.cpuUsage} label="CPU" />
            <ProgressBar value={m?.memoryUsage} label={`RAM${m?.memoryTotal ? ` (${formatBytes(m.memoryUsed)} / ${formatBytes(m.memoryTotal)})` : ''}`} />
            <ProgressBar value={m?.diskUsage} label={`Ổ đĩa${m?.diskTotal ? ` (${formatBytes(m.diskUsed)} / ${formatBytes(m.diskTotal)})` : ''}`} />
            <div className="text-sm"><div className="mb-1 text-xs text-muted">Mạng</div><div className="num">↑ {formatRate(m?.networkUpload)} &nbsp; ↓ {formatRate(m?.networkDownload)}</div></div>
          </div>
          <div className="mt-4 flex flex-wrap gap-2">
            <Badge tone={device.enabled ? 'ok' : 'muted'}>{device.enabled ? 'Đang kích hoạt' : 'Đã vô hiệu hóa'}</Badge>
            <Badge tone={device.locked ? 'warn' : 'muted'}>{device.locked ? 'Đang khóa' : 'Không khóa'}</Badge>
          </div>
        </Card>
        <Card title="Lịch sử xem màn hình" bodyClassName="p-0">
          {(history.data ?? []).length === 0 ? <p className="p-5 text-sm text-muted">Chưa có ai xem màn hình thiết bị này.</p> : (
            <TableWrap>
              <THead cols={['Người xem', 'Chế độ', 'Bắt đầu', 'Kết thúc', 'Trạng thái']} />
              <tbody className="divide-y divide-line">
                {(history.data ?? []).map((h) => (
                  <tr key={h.id}>
                    <td className="td font-medium">{h.username}</td><td className="td text-muted">{h.mode}</td>
                    <td className="td num text-xs text-muted">{formatDateTime(h.startedAt)}</td><td className="td num text-xs text-muted">{formatDateTime(h.endedAt)}</td>
                    <td className="td"><Badge tone={h.status === 'ACTIVE' ? 'ok' : h.status === 'FAILED' ? 'crit' : 'muted'}>{h.status}</Badge></td>
                  </tr>
                ))}
              </tbody>
            </TableWrap>
          )}
        </Card>
      </div>
    </div>
  )
}
