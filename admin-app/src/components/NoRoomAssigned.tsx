// v1.5: trạng thái trống khi giảng viên chưa được phân công phòng nào (hoặc ADMIN chưa tạo phòng).
import { Building2, RefreshCw, ShieldOff } from 'lucide-react';
import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { refreshAccess } from '../lib/accessSync';
import { NO_ROOM_TITLE, type NoRoomState } from '../lib/roomAccess';
import { useTerms } from '../store/termsStore';
import { Button, Empty, Page } from './ui';

export function NoRoomAssigned({ kind }: { kind: Exclude<NoRoomState, null> }) {
  const t = useTerms();
  const navigate = useNavigate();
  const [busy, setBusy] = useState(false);
  const retry = async () => {
    setBusy(true);
    await refreshAccess();
    setBusy(false);
  };
  return (
    <Page>
      <div className="card" role="status">
        {kind === 'unassigned' ? (
          <Empty
            icon={<ShieldOff />}
            title={NO_ROOM_TITLE}
            action={
              <Button size="sm" icon={<RefreshCw className="h-3.5 w-3.5" />} loading={busy} onClick={retry}>
                Kiểm tra lại
              </Button>
            }
          >
            Liên hệ quản trị viên để được phân công phòng. Sau khi được phân công, bấm "Kiểm tra lại" để thấy phòng máy mà không cần đăng nhập lại.
          </Empty>
        ) : (
          <Empty
            icon={<Building2 />}
            title="Chưa có phòng máy nào"
            action={
              <Button size="sm" variant="primary" icon={<Building2 className="h-3.5 w-3.5" />} onClick={() => navigate('/admin')}>
                Mở trang Quản trị
              </Button>
            }
          >
            Tạo phòng ở trang Quản trị (tab Phòng máy), rồi phân công {t.manager} phụ trách.
          </Empty>
        )}
      </div>
    </Page>
  );
}
