import { useState } from 'react'
import { Badge } from '../../../../components/common/Badge'
import { Callout } from '../../../../components/common/Callout'
import { Card } from '../../../../components/common/Card'
import { ErrorBanner } from '../../../../components/common/EmptyState'
import { SearchBox } from '../../../../components/common/Field'
import { SkeletonRows } from '../../../../components/common/Spinner'
import { ProcessTable, type SortKey } from '../../../../components/process/ProcessTable'
import { useApi } from '../../../../hooks/useApi'
import { useDebounce } from '../../../../hooks/useDebounce'
import { processApi } from '../../../../services/api/processApi'
import { timeAgo } from '../../../../utils/format'
import { useDeviceCtx } from './DeviceDetailLayout'

export function ProcessPage() {
  const { device } = useDeviceCtx()
  const [sort, setSort] = useState<SortKey>('cpu_usage')
  const [desc, setDesc] = useState(true)
  const [q, setQ] = useState('')
  const dq = useDebounce(q, 300)
  const { data, loading, error, reload } = useApi(() => processApi.list(device.id, { sort, desc, q: dq, limit: 200 }), [device.id, sort, desc, dq], 5_000)
  const online = device.status === 'ONLINE'
  return (
    <div className="space-y-4">
      {!online && <Callout tone="info" compact>Thiết bị đang offline — danh sách là lần ghi nhận cuối từ Agent.</Callout>}
      <Card
        title="Process đang chạy"
        icon="list"
        subtitle={<>Tổng <span className="num font-semibold text-ink">{data?.total ?? 0}</span> · cập nhật {timeAgo(data?.capturedAt)}</>}
        actions={<><Badge tone="muted" size="sm">Chỉ đọc</Badge><div className="w-56"><SearchBox value={q} onChange={setQ} placeholder="Lọc theo tên..." /></div></>}
        bodyClassName="p-0"
        footer={<span className="text-xs text-muted">Agent gửi danh sách process định kỳ qua TCP. Hệ thống không hỗ trợ kết thúc process từ xa.</span>}
      >
        {error && <div className="p-4"><ErrorBanner message={error} onRetry={() => void reload()} /></div>}
        {loading && !data ? <SkeletonRows rows={8} /> : (
          <ProcessTable rows={data?.items ?? []} sort={sort} desc={desc} onSort={(k) => { if (k === sort) setDesc(!desc); else { setSort(k); setDesc(k !== 'process_name') } }} />
        )}
      </Card>
    </div>
  )
}
