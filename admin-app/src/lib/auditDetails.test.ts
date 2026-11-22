import { describe, expect, it } from 'vitest';
import { fmtAuditDetails, splitTokens } from './auditDetails';

const rooms = (id: number) => ({ 1: 'Phòng A101' } as Record<number, string>)[id];

describe('fmtAuditDetails', () => {
  it('kiểm soát ứng dụng', () => {
    expect(fmtAuditDetails('APP_POLICY', 'roomId=1, mode=BLACKLIST, n=6', rooms)).toBe('Phòng A101 · chặn danh sách · 6 ứng dụng');
    expect(fmtAuditDetails('APP_POLICY', 'roomId=9, mode=OFF, n=0, schedule=#3', rooms)).toBe('phòng #9 · tắt · 0 ứng dụng · lịch hẹn giờ #3');
  });
  it('trình chiếu: danh sách máy có dấu phẩy, nguồn, cờ', () => {
    expect(fmtAuditDetails('BROADCAST_START', 'roomId=1, dispatched=3, computers=[2, 5, 7]', rooms)).toBe('Phòng A101 · đã gửi 3 máy · 3 máy được chọn');
    expect(fmtAuditDetails('BROADCAST_STOP', 'roomId=1, FORCE', rooms)).toBe('Phòng A101 · buộc dừng phiên của người khác');
    expect(fmtAuditDetails('BROADCAST_START', 'roomId=1, dispatched=4, source=LAB01-PC05', rooms)).toBe('Phòng A101 · đã gửi 4 máy · nguồn: LAB01-PC05');
  });
  it('buổi học: tiêu đề có dấu phẩy giữ nguyên', () => {
    expect(fmtAuditDetails('SESSION_START', 'roomId=1, sessionId=7, title=Mạng, Java – 13/11', rooms)).toBe('Phòng A101 · phiên làm việc #7 · “Mạng, Java – 13/11”');
    expect(fmtAuditDetails('SESSION_END', 'roomId=1, sessionId=7, AUTO', rooms)).toBe('Phòng A101 · phiên làm việc #7 · tự động');
  });
  it('lịch hẹn giờ', () => {
    expect(fmtAuditDetails('CREATE_SCHEDULE', 'roomId=1, schedule=#5, LOCK_SCREEN, Khóa giờ nghỉ', rooms)).toContain('lịch hẹn giờ #5');
    expect(fmtAuditDetails('CREATE_SCHEDULE', 'roomId=1, schedule=#5, LOCK_SCREEN, Khóa giờ nghỉ', rooms)).toContain('“Khóa giờ nghỉ”');
  });
  it('chạy ngay lịch hẹn giờ, kết quả tắt tiến trình', () => {
    expect(fmtAuditDetails('UNLOCK_SCREEN', 'OFFLINE – áp dụng khi máy kết nối lại, schedule=#13 (run-now)')).toBe('Máy ngoại tuyến – áp dụng khi máy kết nối lại · lịch hẹn giờ #13 · chạy ngay');
    expect(fmtAuditDetails('SCHEDULE_RUN', 'roomId=1, schedule=#13 (run-now), action=UNLOCK_SCREEN, result=Đã gửi 4 máy', rooms)).toBe('Phòng A101 · lịch hẹn giờ #13 · chạy ngay · Mở khóa · kết quả: Đã gửi 4 máy');
    expect(fmtAuditDetails('KILL_PROCESS', 'pid=4120 → NOT_FOUND')).toBe('PID 4120 – tiến trình không còn chạy');
    expect(fmtAuditDetails('KILL_PROCESS', 'pid=88 → OK')).toBe('PID 88 – đã kết thúc');
  });
  it('fail-safe tự mở khóa (v1.7)', () => {
    expect(fmtAuditDetails('FAILSAFE_UNLOCK', 'silence=17.3s, states=LOCKED+BROADCAST, count=2, at=2026-11-20T09:30:15.000+07:00, RELOCKED')).toBe(
      'mất kết nối 17.3 giây · khi đang khóa + đang xem trình chiếu · 2 lần · lúc 09:30:15 · đã khóa lại khi kết nối lại',
    );
    expect(fmtAuditDetails('FAILSAFE_UNLOCK', 'silence=15.0s, states=EXAM, count=1')).toBe('mất kết nối 15.0 giây · khi đang thi · 1 lần');
  });
  it('các định dạng đặc biệt', () => {
    expect(fmtAuditDetails('MOVE_COMPUTER', 'phòng 1 → 2', rooms)).toBe('Phòng A101 → phòng #2');
    expect(fmtAuditDetails('UPDATE_LAYOUT', 'roomId=1, 5x7, seats=28', rooms)).toBe('Phòng A101 · 5 hàng × 7 cột · 28 máy đã xếp chỗ');
    expect(fmtAuditDetails('UPDATE_ALERT_RULE', 'CPU: threshold=90%, duration=60s, enabled=true')).toBe('CPU · ngưỡng 90% · kéo dài 60 giây · đang bật');
    expect(fmtAuditDetails('END_EXAM', 'AUTO')).toBe('tự động khi hết giờ');
    expect(fmtAuditDetails('ASSIGN_ROOMS', 'user=gv.nam rooms=[1,2]')).toBe('tài khoản gv.nam → phòng 1, 2');
  });
  it('văn bản tự do và rỗng giữ nguyên', () => {
    expect(fmtAuditDetails('CREATE_USER', 'gv.nam (ROLE_TEACHER)')).toBe('gv.nam (ROLE_TEACHER)');
    expect(fmtAuditDetails('LOCK_SCREEN', 'OFFLINE – áp dụng khi máy kết nối lại')).toBe('Máy ngoại tuyến – áp dụng khi máy kết nối lại');
    expect(fmtAuditDetails('LOGIN', null)).toBeNull();
    expect(fmtAuditDetails('X', 'foo=bar')).toBe('foo=bar');
  });
  it('splitTokens không tách dấu phẩy trong []', () => {
    expect(splitTokens('a=1, computers=[1, 2], b=2')).toEqual(['a=1', 'computers=[1, 2]', 'b=2']);
  });
});

describe('fmtAuditDetails – v1.8 lớp / phòng chờ', () => {
  it('lớp: tên trong ngoặc kép, kết quả nhập danh sách', () => {
    expect(fmtAuditDetails('CLASS_CREATE', 'class=#3 "DACS4 – Nhóm 1"')).toBe('lớp #3 “DACS4 – Nhóm 1”');
    expect(fmtAuditDetails('CLASS_IMPORT', 'class=#3, added=30, updated=2, removed=0, skipped=1')).toBe('lớp #3 · thêm 30 · cập nhật 2 · xóa 0 · bỏ qua 1');
    expect(fmtAuditDetails('STUDENT_ACTIVATE', 'class=#3, 2251220001')).toBe('lớp #3 · 2251220001');
  });
  it('cho vào / từ chối: mã + họ tên', () => {
    expect(fmtAuditDetails('PARTICIPANT_ADMIT', 'session=#12, 2251220001 Nguyễn Văn An')).toBe('phiên làm việc #12 · 2251220001 Nguyễn Văn An');
    expect(fmtAuditDetails('ROOM_CODE_ROTATE', 'session=#12')).toBe('phiên làm việc #12');
  });
});
