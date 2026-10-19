import { useEffect, useState } from 'react'
import { COMMAND_STATUS_LABEL, COMMAND_STATUS_TONE, COMMAND_TYPE_LABEL, ERROR_CODE_LABEL } from '../../constants'
import { useRealtimeEvent } from '../../hooks/useRealtime'
import { commandApi } from '../../services/api/commandApi'
import type { CommandGroup } from '../../types'
import { Badge } from '../common/Badge'
import { Icon } from '../common/Icon'

/** Kết quả của một nhóm lệnh: trạng thái tổng + từng thiết bị. Tự cập nhật khi Agent phản hồi. */
export function CommandResult({ group }: { group: CommandGroup }) {
  const [detail, setDetail] = useState<CommandGroup | null>(null)
  const load = () => commandApi.group(group.id).then(setDetail).catch(() => undefined)
  useEffect(() => {
    setDetail(null)
    void load()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [group.id])
  useRealtimeEvent('COMMAND_RESULT', (e) => {
    if (e.groupId === group.id) void load()
  })

  const g = detail ?? group
  const rows = detail?.commands ?? g.results ?? []
  const okCount = rows.filter((c) => c.status === 'SUCCESS').length
  return (
    <div className="overflow-hidden rounded-xl border border-line bg-surface2/50">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-3.5 py-2.5 text-sm">
        <span className="flex items-center gap-2 font-semibold">
          <Icon name="terminal" size={15} className="text-muted" />
          {COMMAND_TYPE_LABEL[g.commandType] ?? g.commandType} <span className="font-normal text-muted">· {g.scope}</span>
        </span>
        <span className="flex items-center gap-2">
          {rows.length > 0 && <span className="num text-xs text-muted">{okCount}/{rows.length} thành công</span>}
          <Badge tone={COMMAND_STATUS_TONE[g.status]} dot pulse={g.status === 'PENDING'}>{COMMAND_STATUS_LABEL[g.status]}</Badge>
        </span>
      </div>
      <ul className="divide-y divide-line/70 text-sm">
        {rows.map((c) => (
          <li key={c.commandId} className="flex items-center justify-between gap-3 px-3.5 py-2">
            <span className="num font-medium">{c.deviceCode}</span>
            <span className="flex items-center gap-2">
              {'resultMessage' in c && (c.resultMessage || c.errorCode) && (
                <span className="max-w-[240px] truncate text-xs text-muted" title={c.resultMessage ?? ''}>
                  {c.errorCode ? ERROR_CODE_LABEL[c.errorCode] ?? c.errorCode : c.resultMessage}
                </span>
              )}
              <Badge tone={COMMAND_STATUS_TONE[c.status]} size="sm">{COMMAND_STATUS_LABEL[c.status]}</Badge>
            </span>
          </li>
        ))}
        {rows.length === 0 && <li className="px-3.5 py-3 text-xs text-muted">Đang chờ phản hồi từ Agent...</li>}
      </ul>
    </div>
  )
}
