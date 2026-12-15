import { app, BrowserWindow, clipboard, desktopCapturer, dialog, ipcMain, screen, session, shell } from 'electron';
import { readFileSync } from 'node:fs';
import { writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { MulticastBroadcaster } from './MulticastBroadcaster';
import { extractZipTo, readZipFile, scanFolder } from './workspaceFiles';
import { parseOverlayCmd, type OverlayCmd } from '../src/lib/strokes';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

/**
 * Địa chỉ Server cho bản đã cài (người dùng không sửa được trong app). Thứ tự ưu tiên:
 * 1) biến môi trường LABMASTER_SERVER_URL,
 * 2) C:\ProgramData\LabMaster\labmaster.env – cấu hình chung của máy, cần quyền quản trị Windows để sửa và không bị
 *    ghi đè khi cài bản mới,
 * 3) `labmaster.env` cạnh file .exe (đi kèm bộ cài, mặc định http://localhost:8080).
 * Không có nguồn nào hợp lệ → null (renderer dùng VITE_SERVER_URL lúc build).
 */
function deployedServerUrl(): string | null {
  const ok = (v: string | undefined) => (v && /^https?:\/\/\S+$/i.test(v.trim()) ? v.trim() : null);
  const env = ok(process.env.LABMASTER_SERVER_URL);
  if (env) return env;
  const files = [
    path.join(process.env.ProgramData ?? 'C:\\ProgramData', 'LabMaster', 'labmaster.env'),
    path.join(path.dirname(app.getPath('exe')), 'labmaster.env'),
  ];
  for (const f of files) {
    try {
      const m = /^\s*LABMASTER_SERVER_URL\s*=\s*"?([^"\r\n]+)"?\s*$/m.exec(readFileSync(f, 'utf8'));
      const v = ok(m?.[1]);
      if (v) return v;
    } catch {
      /* chưa có file → thử nguồn kế tiếp */
    }
  }
  return null;
}
const SERVER_URL = deployedServerUrl();
ipcMain.on('labmaster:server-url', (e) => {
  e.returnValue = SERVER_URL;
});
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

  // v1.11: đóng cửa sổ chính → đóng luôn lớp bút vẽ (nếu không app không thoát được vì còn cửa sổ).
  win.on('closed', () => {
    closeOverlay(false);
    win = null;
  });

  loadRenderer(win, '');
}

/** Nạp renderer (cùng bản build Vite) với hash route – '' = app chính, '/overlay', '/overlay-toolbar' = lớp bút vẽ. */
function loadRenderer(w: BrowserWindow, hash: string) {
  const devUrl = process.env.VITE_DEV_SERVER_URL;
  if (devUrl) void w.loadURL(hash ? `${devUrl}#${hash}` : devUrl);
  else void w.loadFile(path.join(__dirname, '../dist/index.html'), hash ? { hash } : undefined);
}

// ---------------- v1.11 (docs/06 Mục 9.2): chọn nguồn trình chiếu ----------------

/** id nguồn desktopCapturer của mọi cửa sổ thuộc Admin App (bỏ khỏi danh sách chọn cửa sổ). */
function ownWindowSourceIds(): Set<string> {
  const ids = new Set<string>();
  for (const w of BrowserWindow.getAllWindows()) {
    try {
      ids.add(w.getMediaSourceId());
    } catch {
      /* cửa sổ đang đóng */
    }
  }
  return ids;
}

ipcMain.handle('labmaster:list-capture-sources', async () => {
  const sources = await desktopCapturer.getSources({ types: ['screen', 'window'], thumbnailSize: { width: 320, height: 180 }, fetchWindowIcons: false });
  const own = ownWindowSourceIds();
  const primaryId = String(screen.getPrimaryDisplay().id);
  const list = sources
    .filter((s) => !own.has(s.id))
    .map((s) => {
      const kind: 'screen' | 'window' = s.id.startsWith('screen:') ? 'screen' : 'window';
      return {
        id: s.id,
        name: s.name,
        kind,
        thumbnail: s.thumbnail.isEmpty() ? '' : s.thumbnail.toDataURL(),
        displayId: kind === 'screen' && s.display_id ? s.display_id : undefined,
      };
    })
    // Cửa sổ không tên / không có ảnh (cửa sổ ẩn của hệ thống) → không cho chọn
    .filter((s) => s.kind === 'screen' || (s.name.trim() && s.thumbnail));
  // Màn hình trước cửa sổ; màn hình chính lên đầu (hộp chọn mặc định chọn màn hình đầu tiên)
  const rank = (s: (typeof list)[number]) => (s.kind === 'screen' ? (s.displayId === primaryId ? 0 : 1) : 2);
  return list.map((s, i) => ({ s, i })).sort((a, b) => rank(a.s) - rank(b.s) || a.i - b.i).map((x) => x.s);
});

// ---------------- v1.11 (docs/06 Mục 9.3): bút vẽ chú thích ----------------
// Lớp vẽ: cửa sổ trong suốt, không khung, phủ đúng màn hình đang trình chiếu → nét vẽ nằm trên màn hình thật nên tự có
// trong hình gửi sinh viên. Thanh công cụ: cửa sổ nhỏ riêng, setContentProtection(true) → không lọt vào hình trình chiếu.

let overlayWin: BrowserWindow | null = null;
let toolbarWin: BrowserWindow | null = null;
let overlayDisplayId: string | null = null;

const overlayPrefs = (): Electron.WebPreferences => ({
  preload: path.join(__dirname, 'preload.cjs'),
  contextIsolation: true,
  nodeIntegration: false,
  sandbox: true,
  backgroundThrottling: false,
});

function overlayDisplay(): Electron.Display {
  return screen.getAllDisplays().find((d) => String(d.id) === overlayDisplayId) ?? screen.getPrimaryDisplay();
}

function fitOverlay() {
  if (!overlayWin || overlayWin.isDestroyed()) return;
  const d = overlayDisplay();
  overlayWin.setBounds(d.bounds);
  if (toolbarWin && !toolbarWin.isDestroyed()) {
    const b = toolbarWin.getBounds();
    const inside = b.x >= d.bounds.x && b.y >= d.bounds.y && b.x + b.width <= d.bounds.x + d.bounds.width && b.y + b.height <= d.bounds.y + d.bounds.height;
    if (!inside) toolbarWin.setPosition(Math.round(d.workArea.x + (d.workArea.width - b.width) / 2), d.workArea.y + 12);
  }
}

function setOverlayMode(mode: 'draw' | 'mouse') {
  if (!overlayWin || overlayWin.isDestroyed()) return;
  if (mode === 'mouse') {
    overlayWin.setIgnoreMouseEvents(true);
  } else {
    overlayWin.setIgnoreMouseEvents(false);
    overlayWin.focus();
  }
  // Lớp vẽ vừa được kích hoạt có thể nổi lên trên → đưa thanh công cụ lên lại
  if (toolbarWin && !toolbarWin.isDestroyed()) toolbarWin.moveTop();
}

function sendOverlay(cmd: OverlayCmd) {
  for (const w of [overlayWin, toolbarWin]) if (w && !w.isDestroyed()) w.webContents.send('labmaster:overlay-event', cmd);
}

function closeOverlay(notify = true) {
  const o = overlayWin;
  const t = toolbarWin;
  overlayWin = toolbarWin = null;
  overlayDisplayId = null;
  for (const w of [o, t]) if (w && !w.isDestroyed()) w.destroy();
  if (notify && (o || t) && win && !win.isDestroyed()) win.webContents.send('labmaster:overlay-closed');
}

function openOverlay(displayId: string | null): boolean {
  if (overlayWin && !overlayWin.isDestroyed()) {
    overlayDisplayId = displayId;
    fitOverlay();
    setOverlayMode('draw');
    sendOverlay({ type: 'mode', mode: 'draw' });
    return true;
  }
  overlayDisplayId = displayId;
  const d = overlayDisplay();
  const ov = new BrowserWindow({
    ...d.bounds,
    transparent: true,
    backgroundColor: '#00000000',
    frame: false,
    resizable: false,
    movable: false,
    minimizable: false,
    maximizable: false,
    fullscreenable: false,
    skipTaskbar: true,
    hasShadow: false,
    enableLargerThanScreen: true,
    show: false,
    title: 'LabMaster – Lớp bút vẽ',
    webPreferences: overlayPrefs(),
  });
  overlayWin = ov;
  ov.setAlwaysOnTop(true, 'screen-saver');
  ov.setMenu(null);
  ov.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  ov.on('focus', () => toolbarWin && !toolbarWin.isDestroyed() && toolbarWin.moveTop());
  ov.on('closed', () => {
    if (overlayWin === ov) closeOverlay();
  });
  loadRenderer(ov, '/overlay');
  ov.once('ready-to-show', () => {
    if (ov.isDestroyed()) return;
    ov.setBounds(overlayDisplay().bounds); // màn hình khác DPI với màn hình chính: đặt lại sau khi tạo
    ov.showInactive();
    setOverlayMode('draw');
  });

  const TB_W = 640;
  const TB_H = 56;
  const tb = new BrowserWindow({
    x: Math.round(d.workArea.x + (d.workArea.width - TB_W) / 2),
    y: d.workArea.y + 12,
    width: TB_W,
    height: TB_H,
    frame: false,
    resizable: false,
    minimizable: false,
    maximizable: false,
    fullscreenable: false,
    skipTaskbar: true,
    show: false,
    backgroundColor: '#111827',
    title: 'LabMaster – Thanh bút vẽ',
    webPreferences: overlayPrefs(),
  });
  toolbarWin = tb;
  tb.setAlwaysOnTop(true, 'screen-saver');
  // Không xuất hiện trong hình chụp màn hình (Windows 10 2004+: WDA_EXCLUDEFROMCAPTURE) → sinh viên không thấy thanh công cụ
  tb.setContentProtection(true);
  tb.setMenu(null);
  tb.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  tb.on('closed', () => {
    if (toolbarWin === tb) closeOverlay();
  });
  loadRenderer(tb, '/overlay-toolbar');
  tb.once('ready-to-show', () => {
    if (tb.isDestroyed()) return;
    tb.show();
    tb.moveTop();
  });
  return true;
}

ipcMain.handle('labmaster:overlay-open', (_e, displayId: unknown) => openOverlay(typeof displayId === 'string' && /^\d{1,20}$/.test(displayId) ? displayId : null));
ipcMain.handle('labmaster:overlay-close', () => closeOverlay(false));
// Lệnh từ thanh công cụ / lớp vẽ (chỉ nhận từ 2 cửa sổ này): main áp chế độ chuột (xuyên qua) rồi chuyển tiếp cho cả 2.
ipcMain.on('labmaster:overlay-cmd', (e, raw: unknown) => {
  const ours = [overlayWin, toolbarWin].some((w) => w && !w.isDestroyed() && w.webContents === e.sender);
  if (!ours) return;
  const cmd = parseOverlayCmd(raw);
  if (!cmd) return;
  if (cmd.type === 'close') {
    closeOverlay();
    return;
  }
  if (cmd.type === 'mode') setOverlayMode(cmd.mode);
  sendOverlay(cmd);
});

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

/**
 * v1.22 (docs/03 Mục 7.9): ảnh màn hình chính 1280×720 JPEG để app GIẢNG VIÊN gửi cho quản trị viên xem (không cần LabAgent).
 * Trả { jpeg, host } – host = tên máy Windows.
 */
ipcMain.handle('labmaster:capture-staff-screen', async () => {
  const sources = await desktopCapturer.getSources({ types: ['screen'], thumbnailSize: { width: 1280, height: 720 } });
  const primaryId = String(screen.getPrimaryDisplay().id);
  const primary = sources.find((s) => s.display_id === primaryId) ?? sources[0];
  if (!primary || primary.thumbnail.isEmpty()) return null;
  const jpeg = primary.thumbnail.toJPEG(60);
  return { jpeg: jpeg.buffer.slice(jpeg.byteOffset, jpeg.byteOffset + jpeg.byteLength), host: os.hostname() };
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

// v1.12 (docs/03 Mục 17.4): clipboard văn bản của máy giảng viên cho cửa sổ Điều khiển ("Dán clipboard của tôi" /
// "Lấy clipboard máy này"). Chỉ văn bản, tối đa 65 536 ký tự (giới hạn của giao thức).
const CLIPBOARD_MAX = 65_536;
ipcMain.handle('labmaster:clipboard-read-text', () => {
  const text = clipboard.readText();
  return { text: text.slice(0, CLIPBOARD_MAX), truncated: text.length > CLIPBOARD_MAX };
});
ipcMain.handle('labmaster:clipboard-write-text', (_e, text: unknown) => {
  if (typeof text !== 'string') return false;
  clipboard.writeText(text.slice(0, CLIPBOARD_MAX));
  return true;
});

// v1.6 F4: xuất báo cáo buổi học ra PDF – in chính trang đang mở (CSS @media print chỉ giữ bản in A4 `.print-root`)
// rồi hỏi nơi lưu. Trả { saved, path } cho renderer; hủy hộp thoại → saved=false.
// FT-08: dùng chung cho báo cáo bài kiểm tra (kind = 'exam').
const PDF_KIND = { session: 'Báo cáo buổi học', exam: 'Báo cáo bài kiểm tra' } as const;
const pdfFooter = (label: string) =>
  '<div style="width:100%;font-family:Segoe UI,Arial,sans-serif;font-size:8px;color:#666;padding:0 12mm;display:flex;justify-content:space-between">' +
  `<span>Hybrid LabMaster – ${label}</span>` +
  '<span>Trang <span class="pageNumber"></span>/<span class="totalPages"></span></span></div>';

ipcMain.handle('report:pdf', async (e, defaultFileName: unknown, kindArg: unknown) => {
  const kind: keyof typeof PDF_KIND = kindArg === 'exam' ? 'exam' : 'session';
  const fallback = kind === 'exam' ? 'BaoCao_BaiKiemTra.pdf' : 'BaoCao_BuoiHoc.pdf';
  const name = typeof defaultFileName === 'string' && /^[\w.\- ()]{1,120}\.pdf$/.test(defaultFileName) ? defaultFileName : fallback;
  const data = await e.sender.printToPDF({
    pageSize: 'A4',
    printBackground: true,
    preferCSSPageSize: true,
    margins: { marginType: 'default' },
    // Chân trang "Trang x/y" (vẽ trong lề dưới của @page; template cần font-size tường minh, mặc định là 0).
    displayHeaderFooter: true,
    headerTemplate: '<span></span>',
    footerTemplate: pdfFooter(PDF_KIND[kind]),
  });
  const owner = BrowserWindow.fromWebContents(e.sender) ?? win;
  const opts = {
    title: `Lưu ${PDF_KIND[kind].toLowerCase()} (PDF)`,
    defaultPath: path.join(app.getPath('documents'), name),
    filters: [{ name: 'PDF', extensions: ['pdf'] }],
  };
  const r = owner ? await dialog.showSaveDialog(owner, opts) : await dialog.showSaveDialog(opts);
  if (r.canceled || !r.filePath) return { saved: false };
  await writeFile(r.filePath, data);
  return { saved: true, path: r.filePath };
});


// v1.10 (docs/06 Mục 8): bài tập thực hành – chọn thư mục / file zip đề, lưu toàn bộ bài nộp.
// Main chỉ đọc đúng thư mục / file người dùng vừa chọn trong hộp thoại và chỉ ghi vào thư mục người dùng vừa chọn.
const ownerOf = (e: Electron.IpcMainInvokeEvent) => BrowserWindow.fromWebContents(e.sender) ?? win;
/** Thư mục vừa lưu bài nộp – chỉ những thư mục này được mở bằng Explorer (IPC workspace-open-path). */
const lastSavedDirs = new Set<string>();
const errText = (err: unknown) => (err instanceof Error ? err.message : String(err));

ipcMain.handle('workspace-pick-folder', async (e) => {
  const owner = ownerOf(e);
  const opts: Electron.OpenDialogOptions = { title: 'Chọn thư mục đề bài tập', properties: ['openDirectory'] };
  const r = owner ? await dialog.showOpenDialog(owner, opts) : await dialog.showOpenDialog(opts);
  if (r.canceled || !r.filePaths[0]) return null;
  try {
    return await scanFolder(r.filePaths[0]);
  } catch (err) {
    return { error: `Không đọc được thư mục: ${errText(err)}` };
  }
});

ipcMain.handle('workspace-pick-zip', async (e) => {
  const owner = ownerOf(e);
  const opts: Electron.OpenDialogOptions = { title: 'Chọn file .zip chứa đề', properties: ['openFile'], filters: [{ name: 'File nén ZIP', extensions: ['zip'] }] };
  const r = owner ? await dialog.showOpenDialog(owner, opts) : await dialog.showOpenDialog(opts);
  if (r.canceled || !r.filePaths[0]) return null;
  try {
    return await readZipFile(r.filePaths[0]);
  } catch (err) {
    return { error: `Không đọc được file: ${errText(err)}` };
  }
});

ipcMain.handle('workspace-save-dir', async (e, req: unknown) => {
  const { suggestedName, data } = (req ?? {}) as { suggestedName?: unknown; data?: unknown };
  if (!(data instanceof ArrayBuffer)) return { saved: false, error: 'Dữ liệu bài nộp không hợp lệ' };
  const owner = ownerOf(e);
  const opts: Electron.OpenDialogOptions = { title: 'Chọn thư mục lưu bài nộp', properties: ['openDirectory', 'createDirectory'] };
  const r = owner ? await dialog.showOpenDialog(owner, opts) : await dialog.showOpenDialog(opts);
  if (r.canceled || !r.filePaths[0]) return { saved: false };
  try {
    const out = await extractZipTo(r.filePaths[0], typeof suggestedName === 'string' ? suggestedName : 'BaiNop', data);
    lastSavedDirs.add(out.path);
    return { saved: true, path: out.path, count: out.count };
  } catch (err) {
    return { saved: false, error: errText(err) };
  }
});

ipcMain.handle('workspace-open-path', (_e, p: unknown) => (typeof p === 'string' && lastSavedDirs.has(p) ? shell.openPath(p) : Promise.resolve('Đường dẫn không hợp lệ')));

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
  // v1.11: đổi độ phân giải / DPI / cắm-rút màn hình → lớp bút vẽ phủ lại đúng màn hình
  screen.on('display-metrics-changed', fitOverlay);
  screen.on('display-removed', fitOverlay);
});

app.on('window-all-closed', async () => {
  await broadcaster.stop();
  app.quit();
});
