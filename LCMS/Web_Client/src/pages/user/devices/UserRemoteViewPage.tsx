import { Link, useNavigate, useParams } from 'react-router-dom'
import { ErrorBanner } from '../../../components/common/EmptyState'
import { PageHeader } from '../../../components/common/PageHeader'
import { PageLoader } from '../../../components/common/Spinner'
import { ScreenViewer } from '../../../components/screen/ScreenViewer'
import { useDevice } from '../../../hooks/useDevices'

export function UserRemoteViewPage() {
  const id = Number(useParams().id)
  const nav = useNavigate()
  const { device, loading, error } = useDevice(id)
  if (loading && !device) return <PageLoader />
  if (!device) return <ErrorBanner message={error ?? 'Không tìm thấy thiết bị'} />
  return (
    <>
      <PageHeader title={`Màn hình ${device.deviceCode}`} subtitle={<><Link to="/devices" className="text-accent hover:underline">Thiết bị</Link> / <Link to={`/devices/${id}`} className="text-accent hover:underline">{device.deviceCode}</Link> / Xem màn hình</>} />
      <ScreenViewer deviceId={id} onStop={() => nav(`/devices/${id}`)} />
      <p className="mt-3 text-xs text-muted">Chế độ chỉ xem. Việc xem màn hình được ghi vào nhật ký hoạt động.</p>
    </>
  )
}
