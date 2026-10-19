import { Outlet, useOutletContext, useParams } from 'react-router-dom'
import { ErrorBanner } from '../../../../components/common/EmptyState'
import { PageHeader } from '../../../../components/common/PageHeader'
import { PageLoader } from '../../../../components/common/Spinner'
import { RouteTabs } from '../../../../components/common/Tabs'
import { DeviceStatusBadge } from '../../../../components/device/DeviceStatusBadge'
import { useDevice } from '../../../../hooks/useDevices'
import type { Device } from '../../../../types'

export interface DeviceCtx {
  device: Device
  reload: () => Promise<void>
}

export function useDeviceCtx() {
  return useOutletContext<DeviceCtx>()
}

export function DeviceDetailLayout() {
  const id = Number(useParams().id)
  const { device, loading, error, reload } = useDevice(id)
  if (loading && !device) return <PageLoader />
  if (!device) return <ErrorBanner message={error ?? 'Không tìm thấy thiết bị'} onRetry={() => void reload()} />
  const b = `/admin/devices/${id}`
  return (
    <>
      <PageHeader
        crumbs={[{ label: 'Thiết bị', to: '/admin/devices' }, ...(device.roomName ? [{ label: device.roomName, to: `/admin/devices?room=${device.roomId ?? ''}` }] : []), { label: device.deviceCode }]}
        title={<span className="num flex flex-wrap items-center gap-3">{device.deviceCode}<DeviceStatusBadge device={device} /></span>}
        subtitle={<>{device.hostname || 'Chưa có hostname'}{device.ipAddress ? <> · <span className="num">{device.ipAddress}</span></> : null}{device.os ? ` · ${device.os}` : ''}</>}
      />
      <div className="mb-5">
        <RouteTabs items={[
          { to: b, label: 'Tổng quan', icon: 'info', end: true },
          { to: `${b}/monitoring`, label: 'Giám sát', icon: 'activity' },
          { to: `${b}/processes`, label: 'Process', icon: 'list' },
          { to: `${b}/view`, label: 'Xem màn hình', icon: 'eye' },
          { to: `${b}/control`, label: 'Điều khiển', icon: 'mouse' },
          { to: `${b}/lockdown`, label: 'Khóa / Mở khóa', icon: 'lock' },
        ]} />
      </div>
      <Outlet context={{ device, reload } satisfies DeviceCtx} />
    </>
  )
}
