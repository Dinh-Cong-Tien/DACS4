// v1.12 (docs/03 Mục 17.3, docs/06 Mục 10): thiết bị USB – nhãn, nội dung thông báo, huy hiệu thẻ máy (hàm thuần, có test).

export const USB_CLASS_LABEL: Record<string, string> = {
  STORAGE: 'ổ USB',
  PHONE: 'điện thoại',
  NETWORK: 'card mạng USB',
  BLUETOOTH: 'thiết bị Bluetooth',
  CAMERA: 'camera',
  AUDIO: 'thiết bị âm thanh',
  HID: 'bàn phím / chuột',
  OTHER: 'thiết bị USB',
};

/** "ổ USB" (lớp lạ → "thiết bị USB"). */
export function usbClassLabel(deviceClass: string | null | undefined): string {
  return USB_CLASS_LABEL[deviceClass ?? ''] ?? 'thiết bị USB';
}

/** Tên thiết bị gọn: bỏ hậu tố " USB Device" mà Windows hay thêm. */
export function usbDeviceName(name: string | null | undefined): string {
  const n = (name ?? '').replace(/\s+/g, ' ').trim();
  return n.replace(/\s+USB Device$/i, '').trim() || n;
}

/** Huy hiệu USB trên thẻ máy giữ 10 phút sau khi cắm. */
export const USB_BADGE_MS = 10 * 60_000;

export interface UsbMark {
  severity: 'WARN' | 'CRIT';
  /** epoch ms (đồng hồ máy giảng viên lúc nhận). */
  at: number;
  label: string;
}

/** Sự kiện cần thông báo + gắn huy hiệu: cắm thiết bị, mức khác INFO (HID và lớp vô hại là INFO). */
export function isUsbAlert(e: { action: string; severity: string }): e is { action: 'INSERT'; severity: 'WARN' | 'CRIT' } {
  return e.action === 'INSERT' && (e.severity === 'WARN' || e.severity === 'CRIT');
}

/** Nội dung thông báo: "LAB01-PC12 vừa cắm ổ USB: SanDisk Cruzer Blade". */
export function usbNotice(e: { computerName: string; action: string; deviceClass: string; name: string | null }): string {
  const name = usbDeviceName(e.name);
  const verb = e.action === 'REMOVE' ? 'vừa rút' : 'vừa cắm';
  return `${e.computerName} ${verb} ${usbClassLabel(e.deviceClass)}${name ? `: ${name}` : ''}`;
}

/** Huy hiệu còn hiệu lực? */
export function activeUsbMark(mark: UsbMark | undefined, now = Date.now()): UsbMark | null {
  return mark && now - mark.at < USB_BADGE_MS ? mark : null;
}

/** Sự kiện USB realtime → thêm đầu bảng "Thiết bị USB" của phòng đang xem (khử trùng, giữ `limit` dòng). */
export function applyUsbRow<R extends { computerId: number; at: string; action: string; name: string | null }>(
  list: R[],
  row: R & { roomId?: number | null },
  roomId: number,
  limit = 100,
): R[] {
  if (row.roomId != null && row.roomId !== roomId) return list;
  if (list.some((x) => x.computerId === row.computerId && x.at === row.at && x.action === row.action && x.name === row.name)) return list;
  return [row, ...list].slice(0, limit);
}
