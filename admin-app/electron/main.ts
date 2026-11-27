import { app, BrowserWindow, desktopCapturer, dialog, ipcMain, screen, session, shell } from 'electron';
import { writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { MulticastBroadcaster } from './MulticastBroadcaster';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const broadcaster = new MulticastBroadcaster();
let win: BrowserWindow | null = null;
let quitting = false;

function createWindow() {
  win = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 1100,
    minHeight: 680,
    title: 'Hybrid LabMaster – Quản trị phòng máy',
    backgroundColor: '#f4f5f7',
    autoHideMenuBar: true,
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      // Giáo viên thu nhỏ app để trình chiếu khi phát bài giảng → không được hạ timer (docs/06 Mục 0).
      backgroundThrottling: false,
    },
  });

  win.once('ready-to-show', () => win?.show());

  // Mở link ngoài bằng trình duyệt hệ thống, không mở cửa sổ Electron mới.
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:/.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });

  // Đóng app khi đang phát → renderer gọi REST stop trước, sau đó mới đóng thật.
  win.on('close', (e) => {
    if (!quitting && broadcaster.isRunning) {
      e.preventDefault();
      win?.webContents.send('labmaster:before-quit');
      setTimeout(() => {
        quitting = true;
        win?.close();
      }, 1500);
    }
  });

  const devUrl = process.env.VITE_DEV_SERVER_URL;
  if (devUrl) win.loadURL(devUrl);
  else win.loadFile(path.join(__dirname, '../dist/index.html'));
}

ipcMain.handle('labmaster:list-nics', () => {
  const result: { name: string; address: string }[] = [];
  for (const [name, addrs] of Object.entries(os.networkInterfaces())) {
    for (const a of addrs ?? []) {
      if (a.family === 'IPv4' && !a.internal) result.push({ name, address: a.address });
    }
  }
  return result;
});

ipcMain.handle('labmaster:get-screen-source', async () => {
  const sources = await desktopCapturer.getSources({ types: ['screen'], thumbnailSize: { width: 0, height: 0 } });
  const primaryId = String(screen.getPrimaryDisplay().id);
  const primary = sources.find((s) => s.display_id === primaryId) ?? sources[0];
  if (!primary) throw new Error('Không tìm thấy màn hình để phát');
  return primary.id;
});

ipcMain.handle('labmaster:broadcast-start', (_e, nic: string, group: string, port: number, unicastTargets?: string[]) =>
  broadcaster.start(nic, group, port, unicastTargets ?? []),
);
ipcMain.on('labmaster:broadcast-frame', (_e, buf: ArrayBuffer) => {
  try {
    broadcaster.sendFrame(new Uint8Array(buf));
  } catch (err) {
    // Frame lỗi (quá lớn...) → bỏ frame đó, không làm hỏng vòng phát
    console.warn('[broadcast] bỏ frame lỗi:', (err as Error).message);
  }
});
ipcMain.handle('labmaster:broadcast-stop', () => broadcaster.stop());
// v1.8.1 (docs/01 Mục 7.2): địa chỉ + cổng của socket gửi thẳng – gửi kèm REST broadcast/start cho Server báo Agent.
ipcMain.handle('labmaster:broadcast-prepare', () => broadcaster.prepareUnicast());
ipcMain.handle('labmaster:broadcast-targets', (_e, targets: string[]) => broadcaster.setTargets(Array.isArray(targets) ? targets : []));
ipcMain.handle('labmaster:app-version', () => app.getVersion());

// v1.6 F4: xuất báo cáo buổi học ra PDF – in chính trang đang mở (CSS @media print chỉ giữ bản in A4 `.print-root`)
// rồi hỏi nơi lưu. Trả { saved, path } cho renderer; hủy hộp thoại → saved=false.
const PDF_FOOTER =
  '<div style="width:100%;font-family:Segoe UI,Arial,sans-serif;font-size:8px;color:#666;padding:0 12mm;display:flex;justify-content:space-between">' +
  '<span>Hybrid LabMaster – Báo cáo buổi học</span>' +
  '<span>Trang <span class="pageNumber"></span>/<span class="totalPages"></span></span></div>';

ipcMain.handle('report:pdf', async (e, defaultFileName: unknown) => {
  const name = typeof defaultFileName === 'string' && /^[\w.\- ()]{1,120}\.pdf$/.test(defaultFileName) ? defaultFileName : 'BaoCao_BuoiHoc.pdf';
  const data = await e.sender.printToPDF({
    pageSize: 'A4',
    printBackground: true,
    preferCSSPageSize: true,
    margins: { marginType: 'default' },
    // Chân trang "Trang x/y" (vẽ trong lề dưới của @page; template cần font-size tường minh, mặc định là 0).
    displayHeaderFooter: true,
    headerTemplate: '<span></span>',
    footerTemplate: PDF_FOOTER,
  });
  const owner = BrowserWindow.fromWebContents(e.sender) ?? win;
  const opts = {
    title: 'Lưu báo cáo buổi học (PDF)',
    defaultPath: path.join(app.getPath('documents'), name),
    filters: [{ name: 'PDF', extensions: ['pdf'] }],
  };
  const r = owner ? await dialog.showSaveDialog(owner, opts) : await dialog.showSaveDialog(opts);
  if (r.canceled || !r.filePath) return { saved: false };
  await writeFile(r.filePath, data);
  return { saved: true, path: r.filePath };
});

app.whenReady().then(() => {
  // CSP chỉ áp cho bản đóng gói (bản dev cần inline script của Vite).
  if (!process.env.VITE_DEV_SERVER_URL) {
    session.defaultSession.webRequest.onHeadersReceived((details, cb) => {
      cb({
        responseHeaders: {
          ...details.responseHeaders,
          'Content-Security-Policy': [
            // worker-src blob: – v1.8.3 bộ nén JPEG song song của Trình chiếu (lib/jpegEncoderPool.ts)
            "default-src 'self'; script-src 'self'; worker-src 'self' blob:; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; media-src 'self' blob: mediastream:; connect-src 'self' http: https: ws: wss:",
          ],
        },
      });
    });
  }
  createWindow();
});

app.on('window-all-closed', async () => {
  await broadcaster.stop();
  app.quit();
});
