// FT-14 – kiểm thử giao diện (Playwright) + so sánh ảnh chụp (visual regression).
// Chạy UI bằng Vite ở cổng 5288 trong trình duyệt Chromium, REST/STOMP được giả lập trong e2e/mockServer.ts
// → không cần Server Java, không chạm CSDL. Chạy: npm run e2e  ·  cập nhật ảnh chuẩn: npm run e2e:update
import { defineConfig, devices } from '@playwright/test';
import { existsSync } from 'node:fs';
import path from 'node:path';

// Dùng bản Chromium đã có trong máy nếu đúng bản Playwright cần chưa được tải (tránh tải 150 MB).
const cached = path.join(process.env.LOCALAPPDATA ?? '', 'ms-playwright', 'chromium-1248', 'chrome-win64', 'chrome.exe');
const executablePath = process.env.PW_CHROMIUM ?? (existsSync(cached) ? cached : undefined);

export default defineConfig({
  testDir: 'e2e',
  timeout: 30_000,
  expect: { toHaveScreenshot: { maxDiffPixelRatio: 0.01, animations: 'disabled', caret: 'hide' } },
  fullyParallel: false,
  workers: 1,
  reporter: [['list']],
  snapshotPathTemplate: '{testDir}/__screenshots__/{arg}{ext}',
  use: {
    ...devices['Desktop Chrome'],
    baseURL: 'http://localhost:5288',
    viewport: { width: 1440, height: 900 },
    locale: 'vi-VN',
    timezoneId: 'Asia/Ho_Chi_Minh',
    launchOptions: executablePath ? { executablePath } : {},
  },
  webServer: {
    command: 'npx vite --mode e2e --port 5288 --strictPort',
    url: 'http://localhost:5288',
    reuseExistingServer: false,
    timeout: 60_000,
    // Mọi request REST trỏ tới host giả (mockServer.ts chặn hết) – không bao giờ tới Server thật
    env: { E2E: '1', VITE_SERVER_URL: 'http://labmaster-mock.invalid' },
  },
});
