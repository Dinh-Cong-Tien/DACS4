import { useEffect, useState } from 'react'
import { COMMAND_STATUS_LABEL, COMMAND_STATUS_TONE, COMMAND_TYPE_LABEL, ERROR_CODE_LABEL } from '../../constants'
import { useRealtimeEvent } from '../../hooks/useRealtime'
import { commandApi } from '../../services/api/commandApi'
import type { CommandGroup } from '../../types'
import { Badge } from '../common/Badge'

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
  return (
    <div className="rounded-lg border border-line bg-surface2/50 p-3">
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2 text-sm">
        <span className="font-medium">{COMMAND_TYPE_LABEL[g.commandType] ?? g.commandType} · <span className="text-muted">{g.scope}</span></span>
        <Badge tone={COMMAND_STATUS_TONE[g.status]} dot>{COMMAND_STATUS_LABEL[g.status]}</Badge>
      </div>
      <ul className="divide-y divide-line/60 text-sm">
        {(detail?.commands ?? []).map((c) => (
          <li key={c.commandId} className="flex items-center justify-between gap-3 py-1.5">
            <span className="font-medium">{c.deviceCode}</span>
            <span className="flex items-center gap-2">
              {(c.resultMessage || c.errorCode) && (
                <span className="max-w-[220px] truncate text-xs text-muted" title={c.resultMessage ?? ''}>
                  {c.errorCode ? ERROR_CODE_LABEL[c.errorCode] ?? c.errorCode : c.resultMessage}
                </span>
              )}
              <Badge tone={COMMAND_STATUS_TONE[c.status]}>{COMMAND_STATUS_LABEL[c.status]}</Badge>
            </span>
          </li>
        ))}
        {!detail && (g.results ?? []).map((c) => (
          <li key={c.commandId} className="flex items-center justify-between py-1.5">
            <span className="font-medium">{c.deviceCode}</span>
            <Badge tone={COMMAND_STATUS_TONE[c.status]}>{COMMAND_STATUS_LABEL[c.status]}</Badge>
          </li>
        ))}
      </ul>
    </div>
  )
}
