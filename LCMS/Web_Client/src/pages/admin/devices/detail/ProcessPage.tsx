import { useState } from 'react'
import { Card } from '../../../../components/common/Card'
import { ErrorBanner } from '../../../../components/common/EmptyState'
import { SearchBox } from '../../../../components/common/Field'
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
  const { data, error, reload } = useApi(() => processApi.list(device.id, { sort, desc, q: dq, limit: 200 }), [device.id, sort, desc, dq], 5_000)
  return (
    <Card title="Process đang chạy" subtitle={`Tổng ${data?.total ?? 0} · cập nhật ${timeAgo(data?.capturedAt)} · chỉ đọc (không hỗ trợ kết thúc process)`}
      actions={<div className="w-56"><SearchBox value={q} onChange={setQ} placeholder="Lọc theo tên..." /></div>} bodyClassName="p-0">
      {error && <div className="p-4"><ErrorBanner message={error} onRetry={() => void reload()} /></div>}
      <ProcessTable rows={data?.items ?? []} sort={sort} desc={desc} onSort={(k) => { if (k === sort) setDesc(!desc); else { setSort(k); setDesc(k !== 'process_name') } }} />
    </Card>
  )
}
