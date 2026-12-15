import { contextBridge, ipcRenderer } from 'electron';

// Renderer chỉ được gọi Node qua window.labmaster (docs/06 Mục 0).
contextBridge.exposeInMainWorld('labmaster', {
  /** Địa chỉ Server do người triển khai đặt (LABMASTER_SERVER_URL / labmaster.env cạnh .exe); null = dùng bản build. */
  serverUrl: ipcRenderer.sendSync('labmaster:server-url') as string | null,
  listNetworkInterfaces: () => ipcRenderer.invoke('labmaster:list-nics'),
  getPrimaryScreenSourceId: () => ipcRenderer.invoke('labmaster:get-screen-source'),
  /** v1.11: màn hình + cửa sổ có thể trình chiếu (ảnh thu nhỏ 320×180, bỏ cửa sổ của Admin App). */
  listCaptureSources: () => ipcRenderer.invoke('labmaster:list-capture-sources'),
  /** v1.11: lớp bút vẽ chú thích phủ màn hình đang trình chiếu (+ thanh công cụ không lọt vào hình). */
  overlayOpen: (displayId?: string) => ipcRenderer.invoke('labmaster:overlay-open', displayId ?? null),
  overlayClose: () => ipcRenderer.invoke('labmaster:overlay-close'),
  /** Cửa sổ lớp vẽ / thanh công cụ gửi lệnh (main chuyển tiếp cho cả 2). */
  overlaySend: (cmd: unknown) => ipcRenderer.send('labmaster:overlay-cmd', cmd),
  onOverlayEvent: (cb: (cmd: unknown) => void) => {
    const listener = (_e: unknown, cmd: unknown) => cb(cmd);
    ipcRenderer.on('labmaster:overlay-event', listener);
    return () => ipcRenderer.removeListener('labmaster:overlay-event', listener);
  },
  /** Cửa sổ chính: lớp bút vẽ bị đóng từ thanh công cụ (nút Đóng). */
  onOverlayClosed: (cb: () => void) => {
    const listener = () => cb();
    ipcRenderer.on('labmaster:overlay-closed', listener);
    return () => ipcRenderer.removeListener('labmaster:overlay-closed', listener);
  },
  broadcastStart: (nicAddress: string, group: string, port: number, unicastTargets?: string[]) =>
    ipcRenderer.invoke('labmaster:broadcast-start', nicAddress, group, port, unicastTargets),
  broadcastFrame: (jpeg: ArrayBuffer) => ipcRenderer.send('labmaster:broadcast-frame', jpeg),
  broadcastStop: () => ipcRenderer.invoke('labmaster:broadcast-stop'),
  broadcastPrepare: () => ipcRenderer.invoke('labmaster:broadcast-prepare'),
  broadcastSetTargets: (targets: string[]) => ipcRenderer.invoke('labmaster:broadcast-targets', targets),
  appVersion: () => ipcRenderer.invoke('labmaster:app-version'),
  captureStaffScreen: () => ipcRenderer.invoke('labmaster:capture-staff-screen'), // v1.22
  /** v1.12: clipboard văn bản của máy này (≤ 65 536 ký tự) – cửa sổ Điều khiển. */
  clipboardReadText: () => ipcRenderer.invoke('labmaster:clipboard-read-text'),
  clipboardWriteText: (text: string) => ipcRenderer.invoke('labmaster:clipboard-write-text', text),
  /** v1.6 F4: in trang hiện tại ra PDF (printToPDF) + hộp thoại lưu. */
  saveReportPdf: (defaultFileName: string, kind?: 'session' | 'exam') => ipcRenderer.invoke('report:pdf', defaultFileName, kind ?? 'session'),
  /** v1.10: bài tập thực hành – chọn thư mục / file zip đề, lưu toàn bộ bài nộp (giải nén submissions.zip ở main). */
  workspacePickFolder: () => ipcRenderer.invoke('workspace-pick-folder'),
  workspacePickZip: () => ipcRenderer.invoke('workspace-pick-zip'),
  workspaceSaveAll: (req: { suggestedName: string; data: ArrayBuffer }) => ipcRenderer.invoke('workspace-save-dir', req),
  workspaceOpenFolder: (dir: string) => ipcRenderer.invoke('workspace-open-path', dir),
  onBeforeQuit: (cb: () => void) => {
    const listener = () => cb();
    ipcRenderer.on('labmaster:before-quit', listener);
    return () => ipcRenderer.removeListener('labmaster:before-quit', listener);
  },
});
