export {};

declare global {
  interface LabmasterBridge {
    listNetworkInterfaces(): Promise<{ name: string; address: string }[]>;
    getPrimaryScreenSourceId(): Promise<string>;
    /** v1.8.5: trả số máy khác mạng được gửi thẳng (bản cũ: void). */
    broadcastStart(nicAddress: string, group: string, port: number, unicastTargets?: string[]): Promise<number | void>;
    broadcastFrame(jpeg: ArrayBuffer): void;
    broadcastStop(): Promise<void>;
    /** v1.8.1 (docs/01 Mục 7.2): mở socket gửi thẳng, trả IPv4 của máy này + cổng (gửi kèm REST broadcast/start). */
    broadcastPrepare?(): Promise<{ hosts: string[]; port: number }>;
    /** v1.8.1: cập nhật IP các máy nhận (máy khác mạng được gửi thẳng) mà không mở lại socket. */
    broadcastSetTargets?(targets: string[]): Promise<number | void>;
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
