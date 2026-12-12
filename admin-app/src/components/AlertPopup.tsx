import { ShieldAlert, X } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { fmtTime, VIOLATION_LABEL } from '../lib/format';
import { useAlerts } from '../store/alertStore';
import { useTerms } from '../store/termsStore';
import { violationDetailText } from '../lib/integrity';

/** Popup đỏ cảnh báo vi phạm – hiện ở mọi trang (F5.4), kèm còi (alertStore). */
export function AlertStack() {
  const t = useTerms();
  const alerts = useAlerts((s) => s.alerts);
  const navigate = useNavigate();
  if (!alerts.length) return null;
  return (
    <div className="fixed right-5 top-20 z-[55] flex w-[360px] flex-col gap-2.5">
      {alerts.map((a, i) => (
        <div key={a.key} className="card animate-slideRight overflow-hidden border-crit/50 shadow-pop ring-1 ring-crit/30" role="alert">
          <div className="flex items-center gap-2 bg-crit px-3.5 py-2 text-white">
            <ShieldAlert className="h-4 w-4 animate-attention" />
            <span className="text-xs font-semibold">Cảnh báo vi phạm</span>
            <span className="num ml-auto text-xs text-white/85">{fmtTime(a.detectedAt)}</span>
            <button onClick={() => useAlerts.getState().dismiss(a.key)} className="-mr-1 rounded-md p-0.5 transition hover:bg-white/20" aria-label="Đóng cảnh báo" title="Đóng">
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
          <div className="px-3.5 py-3">
            <div className="flex items-baseline justify-between gap-2">
              <span className="text-[15px] font-semibold">{a.computerName}</span>
              <span className="text-sm font-semibold text-crit">{VIOLATION_LABEL[a.violationType] ?? a.violationType}</span>
            </div>
            {a.details && <div className="mt-1 font-mono text-xs text-muted">{violationDetailText(a.details)}</div>}
            <div className="mt-2.5 flex items-center gap-3 text-xs">
              <button
                className="link text-xs"
                onClick={() => {
                  navigate(`/exams/${a.examId}`);
                  useAlerts.getState().dismiss(a.key);
                }}
              >
                Mở {t.exam} →
              </button>
              <button
                className="link text-xs"
                onClick={() => {
                  navigate(`/computers/${a.computerId}`);
                  useAlerts.getState().dismiss(a.key);
                }}
              >
                Xem máy
              </button>
              {i === 0 && alerts.length > 1 && (
                <button className="ml-auto text-muted transition hover:text-ink" onClick={() => useAlerts.getState().dismissAll()}>
                  Đóng tất cả ({alerts.length})
                </button>
              )}
            </div>
          </div>
        </div>
      ))}
    </div>
  );
}
