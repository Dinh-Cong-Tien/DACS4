import { describe, expect, it } from 'vitest';
import { USB_BADGE_MS, activeUsbMark, applyUsbRow, isUsbAlert, usbClassLabel, usbDeviceName, usbNotice } from './usb';

describe('usb', () => {
  it('nội dung thông báo theo spec', () => {
    expect(usbNotice({ computerName: 'LAB01-PC12', action: 'INSERT', deviceClass: 'STORAGE', name: 'SanDisk Cruzer Blade USB Device' })).toBe(
      'LAB01-PC12 vừa cắm ổ USB: SanDisk Cruzer Blade',
    );
    expect(usbNotice({ computerName: 'PC1', action: 'REMOVE', deviceClass: 'PHONE', name: null })).toBe('PC1 vừa rút điện thoại');
  });
  it('nhãn lớp, tên thiết bị', () => {
    expect(usbClassLabel('NETWORK')).toBe('card mạng USB');
    expect(usbClassLabel('XYZ')).toBe('thiết bị USB');
    expect(usbDeviceName('  Kingston  DataTraveler USB Device ')).toBe('Kingston DataTraveler');
    expect(usbDeviceName('USB Device')).toBe('USB Device');
  });
  it('chỉ cắm + mức WARN/CRIT mới báo', () => {
    expect(isUsbAlert({ action: 'INSERT', severity: 'WARN' })).toBe(true);
    expect(isUsbAlert({ action: 'INSERT', severity: 'CRIT' })).toBe(true);
    expect(isUsbAlert({ action: 'INSERT', severity: 'INFO' })).toBe(false);
    expect(isUsbAlert({ action: 'REMOVE', severity: 'CRIT' })).toBe(false);
  });
  it('huy hiệu hết hạn sau 10 phút', () => {
    const m = { severity: 'WARN' as const, at: 1000, label: 'ổ USB' };
    expect(activeUsbMark(m, 1000 + USB_BADGE_MS - 1)).toBe(m);
    expect(activeUsbMark(m, 1000 + USB_BADGE_MS)).toBeNull();
    expect(activeUsbMark(undefined, 0)).toBeNull();
  });
});

describe('applyUsbRow', () => {
  type Row = { computerId: number; at: string; action: string; name: string | null; roomId: number };
  const r = (computerId: number, at: string, roomId = 1): Row => ({ computerId, at, action: 'INSERT', name: 'X', roomId });
  it('thêm đầu, bỏ phòng khác và trùng lặp, giới hạn', () => {
    let l = applyUsbRow<Row>([], r(1, 'a'), 1);
    l = applyUsbRow(l, r(2, 'b'), 1);
    expect(l.map((x) => x.computerId)).toEqual([2, 1]);
    expect(applyUsbRow(l, r(3, 'c', 2), 1)).toBe(l);
    expect(applyUsbRow(l, r(2, 'b'), 1)).toBe(l);
    expect(applyUsbRow(l, r(4, 'd'), 1, 2).map((x) => x.computerId)).toEqual([4, 2]);
  });
});
