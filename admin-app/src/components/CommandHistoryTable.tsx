// Bảng lịch sử lệnh (trang Lịch sử lệnh + tab ở chi tiết máy, v1.3).
import { Link } from 'react-router-dom';
import type { CommandHistoryEntry } from '../api/types';
import { fmtAuditDetails } from '../lib/auditDetails';
import { AUDIT_ACTION_LABEL, AUDIT_ACTION_TONE, fmtAgo, fmtDateTime } from '../lib/format';
import { useRoomNameOf } from '../store/computerStore';
import { useTerms } from '../store/termsStore';
import { Avatar, Badge, cx } from './ui';

export function CommandHistoryTable({ rows, showComputer = true }: { rows: CommandHistoryEntry[]; showComputer?: boolean }) {
  useTerms(); // nhãn lệnh (AUDIT_ACTION_LABEL) đổi theo bộ từ
  const roomNameOf = useRoomNameOf();
  return (
    <div className="overflow-x-auto">
      <table className={cx('table-base', showComputer ? 'min-w-[860px]' : 'min-w-[640px]')}>
        <thead>
          <tr>
            <th className="w-40">Thời gian</th>
            <th className="w-40">Tài khoản</th>
            <th className="w-40">Lệnh</th>
            {showComputer && <th className="w-40">Đối tượng</th>}
            <th>Chi tiết</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.id}>
              <td>
                <span className="num block whitespace-nowrap text-xs">{fmtDateTime(r.createdAt)}</span>
                {Date.now() - new Date(r.createdAt).getTime() < 86_400_000 && <span className="block text-2xs text-muted">{fmtAgo(r.createdAt)}</span>}
              </td>
              <td>
                <span className="flex items-center gap-2.5">
                  <Avatar name={r.username} size={26} />
                  <span className="text-sm font-medium">{r.username}</span>
                </span>
              </td>
              <td>
                <Badge size="sm" tone={AUDIT_ACTION_TONE[r.action] ?? 'muted'}>
                  {AUDIT_ACTION_LABEL[r.action] ?? r.action}
                </Badge>
              </td>
              {showComputer && (
                <td className="font-mono text-xs">
                  {r.targetComputerId != null && r.targetComputerName ? (
                    <Link
                      to={`/computers/${r.targetComputerId}`}
                      className="font-semibold text-ink hover:text-accent hover:underline"
                      title={`Xem chi tiết ${r.targetComputerName}`}
                    >
                      {r.targetComputerName}
                    </Link>
                  ) : (
                    (r.targetComputerName ?? <span className="text-muted">—</span>)
                  )}
                </td>
              )}
              <td className="max-w-0 truncate text-ink/85" title={r.details ?? undefined}>
                {fmtAuditDetails(r.action, r.details, roomNameOf) ?? <span className="text-muted">—</span>}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
