// FT-14 – kiểm thử giao diện chính + ảnh chụp chuẩn (Giám sát, Tổng quan, Bài kiểm tra).
import { expect, test } from '@playwright/test';
import { installMock, login } from './mockServer';

test.describe('Giám sát phòng máy', () => {
  test('hiện lưới máy, hàng Cần chú ý và khớp ảnh chuẩn', async ({ page }) => {
    await installMock(page);
    await login(page);
    await page.goto('/#/monitor');
    await expect(page.locator('[data-computer-id]')).toHaveCount(16);
    await expect(page.getByRole('heading', { name: 'LAB01' })).toBeVisible();
    await expect(page).toHaveScreenshot('monitor.png', { fullPage: false });
  });

  test('phím tắt: 5 lọc ngoại tuyến, A chọn tất cả, L mở hộp khóa → khóa → Hoàn tác', async ({ page }) => {
    const st = await installMock(page);
    await login(page);
    await page.goto('/#/monitor');
    await expect(page.locator('[data-computer-id]')).toHaveCount(16);
    await page.locator('body').click({ position: { x: 5, y: 5 } });
    await page.keyboard.press('5'); // Ngoại tuyến
    await expect(page.locator('[data-computer-id]')).toHaveCount(2);
    await page.keyboard.press('1'); // Tất cả
    await expect(page.locator('[data-computer-id]')).toHaveCount(16);
    await page.keyboard.press('a');
    await expect(page.getByText(/Đã chọn\s*16\s*máy/)).toBeVisible();
    await page.keyboard.press('l');
    const dlg = page.getByRole('dialog');
    await expect(dlg).toContainText('Khóa màn hình');
    await dlg.getByRole('button', { name: /^Khóa màn hình$/ }).click();
    await expect.poll(() => st.commands.length).toBe(1);
    expect(st.commands[0].command).toBe('LOCK_SCREEN');
    await page.getByRole('button', { name: 'Hoàn tác' }).click();
    await expect.poll(() => st.commands.length).toBe(2);
    expect(st.commands[1].command).toBe('UNLOCK_SCREEN');
    // Hoàn tác: bỏ máy 5 (đã khóa sẵn trước lệnh); giữ 2 máy ngoại tuyến để hủy ý định "khóa khi bật"
    expect(st.commands[1].ids).toHaveLength(15);
    expect(st.commands[1].ids).not.toContain(5);
  });

  test('mũi tên di chuyển giữa các thẻ máy', async ({ page }) => {
    await installMock(page);
    await login(page);
    await page.goto('/#/monitor');
    const first = page.locator('[data-computer-id="1"]');
    await first.focus();
    await page.keyboard.press('ArrowRight');
    await expect(page.locator('[data-computer-id="2"]')).toBeFocused();
    await page.keyboard.press('Home');
    await expect(first).toBeFocused();
  });
});

test('Ctrl+K mở bảng lệnh, gõ để chuyển trang', async ({ page }) => {
  await installMock(page);
  await login(page);
  await page.goto('/#/monitor');
  await expect(page.locator('[data-computer-id]')).toHaveCount(16);
  await page.keyboard.press('Control+k');
  const box = page.getByRole('combobox');
  await expect(box).toBeFocused();
  await box.fill('canh bao');
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/#\/alerts/);
});

test('Tổng quan khớp ảnh chuẩn', async ({ page }) => {
  await installMock(page);
  await login(page);
  await page.goto('/#/overview');
  await expect(page.getByText('Trực tuyến').first()).toBeVisible();
  await expect(page).toHaveScreenshot('overview.png');
});

test('Chi tiết bài kiểm tra khớp ảnh chuẩn và có nút Xuất PDF', async ({ page }) => {
  const st = await installMock(page);
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await login(page);
  await page.goto('/#/exams/41');
  await expect(page.getByText('Kiểm tra giữa kỳ – Cấu trúc dữ liệu').first()).toBeVisible();
  await expect(page.getByRole('button', { name: 'Xuất PDF' })).toBeVisible();
  await page.waitForLoadState('networkidle');
  expect(errors).toEqual([]);
  expect(st.unmocked).toEqual([]);
  await expect(page).toHaveScreenshot('exam-detail.png');
});

test('tài khoản dùng mật khẩu mặc định phải đổi mật khẩu trước khi dùng', async ({ page }) => {
  const st = await installMock(page, { mustChangePassword: true });
  await login(page);
  const dlg = page.getByRole('dialog');
  await expect(dlg).toContainText('Đặt mật khẩu mới');
  await page.keyboard.press('Escape');
  await expect(dlg).toBeVisible(); // không đóng được
  await dlg.getByLabel('Mật khẩu hiện tại', { exact: true }).fill('Password@123');
  await dlg.getByLabel('Mật khẩu mới', { exact: true }).fill('MatKhauMoi#2026');
  await dlg.getByLabel(/Nhập lại/).fill('MatKhauMoi#2026');
  await dlg.getByRole('button', { name: 'Đổi mật khẩu' }).click();
  await expect(dlg).toBeHidden();
  expect(st.mustChangePassword).toBe(false);
});

test('hướng dẫn lần đầu hiện 4 bước và không hiện lại', async ({ page }) => {
  await installMock(page, { tourDone: false });
  await login(page);
  await page.goto('/#/monitor');
  const tour = page.getByRole('dialog', { name: /Hướng dẫn/ });
  await expect(tour).toContainText('Bước 1/4');
  for (let i = 0; i < 3; i++) await tour.getByRole('button', { name: 'Tiếp' }).click();
  await expect(tour).toContainText('Bước 4/4');
  await tour.getByRole('button', { name: 'Bắt đầu dùng' }).click();
  await expect(tour).toBeHidden();
  await page.reload();
  await login(page);
  await page.goto('/#/monitor');
  await expect(page.locator('[data-computer-id]')).toHaveCount(16);
  await expect(page.getByRole('dialog', { name: /Hướng dẫn/ })).toHaveCount(0);
});

test('buổi học đang mở: hàng Cần chú ý có máy giơ tay + máy ngoại tuyến (ảnh chuẩn)', async ({ page }) => {
  await installMock(page, { liveSession: true });
  await login(page);
  await page.goto('/#/monitor');
  const queue = page.getByRole('region', { name: 'Cần chú ý' });
  await expect(queue).toContainText('LAB01-PC06');
  await expect(queue).toContainText('2 máy ngoại tuyến');
  await expect(page).toHaveScreenshot('monitor-attention.png');
  await queue.getByRole('button', { name: 'Lọc máy ngoại tuyến' }).click();
  await expect(page.locator('[data-computer-id]')).toHaveCount(2);
  // Lọc tạm từ hàng Cần chú ý không được nhớ cho lần mở app sau
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('labmaster.settings') || '{}').monitorFilter ?? 'ALL')).toBe('ALL');
});

test('mở app → về trang đã mở lần trước', async ({ page }) => {
  await installMock(page, { lastPage: '/alerts' });
  await login(page);
  await expect(page).toHaveURL(/#\/alerts$/);
});

test('bảng lệnh nhanh (ảnh chuẩn)', async ({ page }) => {
  await installMock(page);
  await login(page);
  await page.goto('/#/monitor');
  await expect(page.locator('[data-computer-id]')).toHaveCount(16);
  await page.keyboard.press('Control+k');
  await expect(page.getByRole('combobox')).toBeFocused();
  await expect(page).toHaveScreenshot('palette.png');
});

test('kết thúc buổi học: hộp thoại có các bước tự động', async ({ page }) => {
  await installMock(page, { liveSession: true });
  await login(page);
  await page.goto('/#/monitor');
  await page.getByRole('button', { name: /Kết thúc buổi học/ }).click();
  const dlg = page.getByRole('dialog');
  await expect(dlg).toContainText('Thu các bài tập đang chạy');
  await expect(dlg).toContainText('Khóa cả phòng');
  await expect(page).toHaveScreenshot('end-session.png');
});
