export {};

declare global {
  interface LabmasterBridge {
    listNetworkInterfaces(): Promise<{ name: string; address: string }[]>;
    getPrimaryScreenSourceId(): Promise<string>;
    broadcastStart(nicAddress: string, group: string, port: number): Promise<void>;
    broadcastFrame(jpeg: ArrayBuffer): void;
    broadcastStop(): Promise<void>;
    appVersion(): Promise<string>;
    /** v1.6 F4 (IPC `report:pdf`): printToPDF trang hiện tại (CSS in A4) → hộp thoại lưu. Bản cũ không có. */
    saveReportPdf?(defaultFileName: string): Promise<{ saved: boolean; path?: string }>;
    onBeforeQuit(cb: () => void): () => void;
  }
  interface Window {
    /** Chỉ tồn tại khi chạy trong Electron (preload.ts). */
    labmaster?: LabmasterBridge;
  }
}
