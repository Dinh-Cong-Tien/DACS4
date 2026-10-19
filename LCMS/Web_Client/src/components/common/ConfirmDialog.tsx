import type { ReactNode } from 'react'
import { cx } from '../../utils/cx'
import { Button } from './Button'
import { Icon, type IconName } from './Icon'
import { Modal } from './Modal'

export function ConfirmDialog({ title, message, confirmLabel = 'Xác nhận', cancelLabel = 'Hủy', danger, warn, icon, loading, onConfirm, onCancel }: {
  title: string
  message: ReactNode
  confirmLabel?: string
  cancelLabel?: string
  danger?: boolean
  warn?: boolean
  icon?: IconName
  loading?: boolean
  onConfirm: () => void
  onCancel: () => void
}) {
  const tone = danger ? 'bg-crit/[0.12] text-crit' : warn ? 'bg-warn/[0.12] text-warn' : 'bg-accent/[0.12] text-accent'
  return (
    <Modal
      title={title}
      size="sm"
      onClose={onCancel}
      footer={
        <>
          <Button variant="ghost" onClick={onCancel}>{cancelLabel}</Button>
          <Button variant={danger ? 'danger' : warn ? 'warn' : 'primary'} loading={loading} onClick={onConfirm}>{confirmLabel}</Button>
        </>
      }
    >
      <div className="flex items-start gap-4">
        <span className={cx('grid h-11 w-11 shrink-0 place-items-center rounded-xl', tone)}>
          <Icon name={icon ?? (danger ? 'alert' : warn ? 'alertCircle' : 'helpCircle')} size={22} />
        </span>
        <div className="text-sm leading-relaxed text-muted">{message}</div>
      </div>
    </Modal>
  )
}
