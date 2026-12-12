import type { ComputerStatus, ExamStatus } from '../api/types';
import { EXAM_STATUS_LABEL, STATUS_LABEL } from '../lib/format';
import { AlertTriangle, Check, ClipboardList, Lock, WifiOff } from 'lucide-react';
import { Badge, type Tone } from './ui';

/** UX-09: mỗi trạng thái có icon riêng ngoài màu – người mù màu đỏ-lục vẫn phân biệt được. */
const STATUS_ICON: Record<ComputerStatus, typeof Check> = { ONLINE: Check, OFFLINE: WifiOff, LOCKED: Lock, IN_EXAM: ClipboardList };

/** Màu trạng thái máy (docs/06 Mục 3): xanh lá ONLINE, xám OFFLINE, vàng LOCKED, xanh dương IN_EXAM. */
export const STATUS_TONE: Record<ComputerStatus, Tone> = {
  ONLINE: 'ok',
  OFFLINE: 'muted',
  LOCKED: 'warn',
  IN_EXAM: 'info',
};

export function StatusPill({ status, violation, size = 'sm' }: { status: ComputerStatus; violation?: boolean; size?: 'sm' | 'md' }) {
  if (violation) {
    return (
      <Badge tone="crit" solid size={size} icon={<AlertTriangle className="h-3 w-3" aria-hidden />}>
        Vi phạm
      </Badge>
    );
  }
  const Icon = STATUS_ICON[status];
  return (
    <Badge tone={STATUS_TONE[status]} size={size} icon={<Icon className="h-3 w-3" aria-hidden />}>
      {STATUS_LABEL[status]}
    </Badge>
  );
}

export const statusDot = (s: ComputerStatus) =>
  ({ ONLINE: 'bg-ok', OFFLINE: 'bg-muted/60', LOCKED: 'bg-warn', IN_EXAM: 'bg-info' })[s];

const EXAM_TONE: Record<ExamStatus, Tone> = { DRAFT: 'muted', ACTIVE: 'ok', ENDING: 'warn', FINISHED: 'accent' };

export function ExamStatusPill({ status, size = 'sm' }: { status: ExamStatus; size?: 'sm' | 'md' }) {
  return (
    <Badge tone={EXAM_TONE[status]} dot={status !== 'DRAFT'} pulse={status === 'ACTIVE' || status === 'ENDING'} size={size}>
      {EXAM_STATUS_LABEL[status]}
    </Badge>
  );
}
