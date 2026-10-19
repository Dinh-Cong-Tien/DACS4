import type { ReactNode } from 'react'
import type { Device } from '../../types'
import { formatDateTime, formatUptime, timeAgo } from '../../utils/format'
import { Badge } from '../common/Badge'

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex items-start justify-between gap-4 border-b border-line/70 py-2.5 last:border-0">
      <dt className="shrink-0 text-xs font-medium text-muted">{label}</dt>
      <dd className="num min-w-0 break-words text-right text-sm">{children}</dd>
    </div>
  )
}

export function DeviceInfoList({ device, withAgent = true }: { device: Device; withAgent?: boolean }) {
  return (
    <dl>
      <Row label="Hostname">{device.hostname || '—'}</Row>
      <Row label="Device ID">{device.deviceCode}</Row>
      <Row label="Địa chỉ IP">{device.ipAddress || '—'}</Row>
      <Row label="MAC">{device.macAddress || '—'}</Row>
      <Row label="Hệ điều hành">{device.os || '—'}</Row>
      <Row label="Kiến trúc">{device.architecture || '—'}</Row>
      <Row label="Uptime">{device.status === 'ONLINE' ? formatUptime(device.uptimeSeconds) : '—'}</Row>
      <Row label="Phòng">{device.roomName || '—'}</Row>
      {withAgent && (
        <>
          <Row label="Phiên bản Agent">{device.agentVersion || '—'}</Row>
          <Row label="Trạng thái Agent">
            <Badge tone={device.connected ? 'ok' : 'muted'} dot pulse={device.connected}>{device.connected ? 'Đang kết nối' : 'Không kết nối'}</Badge>
          </Row>
          <Row label="Heartbeat cuối">{timeAgo(device.lastHeartbeat)}</Row>
          <Row label="Kết nối lúc">{formatDateTime(device.connectedAt)}</Row>
          {device.lastError && <Row label="Lỗi Agent"><span className="text-crit">{device.lastError}</span></Row>}
        </>
      )}
    </dl>
  )
}
