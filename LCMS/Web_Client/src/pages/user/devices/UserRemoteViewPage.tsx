import { useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { Callout } from '../../../components/common/Callout'
import { Card } from '../../../components/common/Card'
import { EmptyState, ErrorBanner } from '../../../components/common/EmptyState'
import { Button } from '../../../components/common/Button'
import { PageHeader } from '../../../components/common/PageHeader'
import { PageLoader } from '../../../components/common/Spinner'
import { Segmented } from '../../../components/common/Tabs'
import { DeviceStatusBadge } from '../../../components/device/DeviceStatusBadge'
import { ScreenViewer } from '../../../components/screen/ScreenViewer'
import { ControlSurface } from '../../../components/control/ControlSurface'
import { useAuth } from '../../../hooks/useAuth'
import { useDevice } from '../../../hooks/useDevices'

export function UserRemoteViewPage() {
  const id = Number(useParams().id)
  const nav = useNavigate()
  const { user } = useAuth()
  const { device, loading, error } = useDevice(id)
  const [mode, setMode] = useState<'view' | 'control'>('view')

  if (loading && !device) return <PageLoader />
  if (!device) return <ErrorBanner message={error ?? 'Không tìm thấy thiết bị'} />
  const backTo = user?.role === 'TEACHER' ? '/teacher' : `/devices/${id}`
  const listTo = user?.role === 'TEACHER' ? '/teacher' : '/devices'
  const online = device.status === 'ONLINE'
  const canControl = user?.role === 'ADMIN' || user?.role === 'TEACHER'

  const handleBack = () => {
    if (window.history.length > 1) {
      nav(-1)
    } else {
      nav(backTo)
    }
  }

  return (
    <>
      <PageHeader
        crumbs={[{ label: 'Thiết bị', to: listTo }, { label: device.deviceCode, to: backTo }, { label: mode === 'control' ? 'Điều khiển từ xa' : 'Xem màn hình' }]}
        title={<span className="num flex flex-wrap items-center gap-3">{device.deviceCode}<DeviceStatusBadge device={device} /></span>}
        subtitle={<>{device.hostname || 'Chưa có hostname'}{device.ipAddress ? <> · <span className="num">{device.ipAddress}</span></> : null}{device.roomName ? ` · ${device.roomName}` : ''}</>}
        actions={
          <div className="flex items-center gap-2">
            {online && canControl && (
              <Segmented<'view' | 'control'>
                size="sm"
                value={mode}
                onChange={setMode}
                items={[
                  { key: 'view', label: 'Chỉ xem', icon: 'eye' },
                  { key: 'control', label: 'Điều khiển (UltraViewer)', icon: 'mouse', tone: 'accent' },
                ]}
              />
            )}
            <Button icon="arrowLeft" onClick={handleBack}>Quay lại</Button>
          </div>
        }
      />
      {!online ? (
        <Card><EmptyState icon="wifiOff" title="Thiết bị đang offline" hint="Không thể xem màn hình cho tới khi Agent kết nối lại với máy chủ." action={<Button size="sm" onClick={handleBack}>Quay lại</Button>} /></Card>
      ) : device.canViewScreen === false ? (
        <Card><EmptyState icon="eyeOff" title="Bạn chưa được cấp quyền xem màn hình" hint="Liên hệ quản trị viên để được bật quyền “Xem màn hình” cho thiết bị này." /></Card>
      ) : mode === 'control' ? (
        <div className="space-y-3">
          <ControlSurface deviceId={id} deviceCode={device.deviceCode} />
          <Callout tone="accent" compact icon="mouse">
            Chế độ điều khiển từ xa (tương tự UltraViewer): Chuột và bàn phím của bạn được gửi trực tiếp tới máy tính của sinh viên qua mạng LAN.
          </Callout>
        </div>
      ) : (
        <div className="space-y-3">
          <ScreenViewer deviceId={id} onStop={handleBack} />
          <Callout tone="info" compact icon="shield">Chế độ chỉ xem. Khung hình được Agent chụp, nén JPEG và truyền qua máy chủ; phiên xem được ghi vào nhật ký hoạt động.</Callout>
        </div>
      )}
    </>
  )
}
