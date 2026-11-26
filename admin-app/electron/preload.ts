import { contextBridge, ipcRenderer } from 'electron';

// Renderer chỉ được gọi Node qua window.labmaster (docs/06 Mục 0).
contextBridge.exposeInMainWorld('labmaster', {
  listNetworkInterfaces: () => ipcRenderer.invoke('labmaster:list-nics'),
  getPrimaryScreenSourceId: () => ipcRenderer.invoke('labmaster:get-screen-source'),
  broadcastStart: (nicAddress: string, group: string, port: number, unicastTargets?: string[]) =>
    ipcRenderer.invoke('labmaster:broadcast-start', nicAddress, group, port, unicastTargets),
  broadcastFrame: (jpeg: ArrayBuffer) => ipcRenderer.send('labmaster:broadcast-frame', jpeg),
  broadcastStop: () => ipcRenderer.invoke('labmaster:broadcast-stop'),
  broadcastPrepare: () => ipcRenderer.invoke('labmaster:broadcast-prepare'),
  broadcastSetTargets: (targets: string[]) => ipcRenderer.invoke('labmaster:broadcast-targets', targets),
  appVersion: () => ipcRenderer.invoke('labmaster:app-version'),
  /** v1.6 F4: in trang hiện tại ra PDF (printToPDF) + hộp thoại lưu. */
  saveReportPdf: (defaultFileName: string) => ipcRenderer.invoke('report:pdf', defaultFileName),
  onBeforeQuit: (cb: () => void) => {
    const listener = () => cb();
    ipcRenderer.on('labmaster:before-quit', listener);
    return () => ipcRenderer.removeListener('labmaster:before-quit', listener);
  },
});
