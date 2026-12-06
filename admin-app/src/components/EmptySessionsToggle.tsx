// v1.18 – nút "Hiện / Ẩn buổi trống" (buổi đã kết thúc, không ai có mặt) – dùng ở trang Buổi học và Giám sát đào tạo.
import { Eye, EyeOff } from 'lucide-react';
import { useState } from 'react';
import { loadShowEmpty, saveShowEmpty } from '../lib/sessionFilter';
import { useTerms } from '../store/termsStore';
import { Badge, Button } from './ui';

/** Trạng thái "hiện buổi trống" – nhớ trong localStorage. */
export function useShowEmptySessions(): [boolean, (v: boolean) => void] {
  const [show, setShow] = useState(loadShowEmpty);
  return [
    show,
    (v: boolean) => {
      saveShowEmpty(v);
      setShow(v);
    },
  ];
}

export function EmptySessionsToggle({ count, show, onChange }: { count: number; show: boolean; onChange: (v: boolean) => void }) {
  const tm = useTerms();
  if (!count) return null;
  return (
    <Button
      size="sm"
      variant="ghost"
      icon={show ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
      onClick={() => onChange(!show)}
      aria-pressed={show}
      title={`${tm.Session} trống = đã kết thúc mà không máy nào có mặt và không ai vào bằng mã phòng (thường do bấm nhầm hoặc kiểm thử)`}
    >
      {show ? `Ẩn ${count} ${tm.session} trống` : `Hiện ${count} ${tm.session} trống`}
    </Button>
  );
}

export function EmptySessionBadge() {
  const tm = useTerms();
  return (
    <Badge tone="muted" size="sm" title={`Đã kết thúc, không ai có mặt – ${tm.session} trống`}>
      Trống
    </Badge>
  );
}
