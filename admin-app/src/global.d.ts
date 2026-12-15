import type { CaptureSource } from './lib/captureSources';

export {};

declare global {
  interface LabmasterBridge {
    /** Địa chỉ Server do người triển khai đặt (LABMASTER_SERVER_URL / labmaster.env cạnh .exe); null = dùng bản build. */
    serverUrl?: string | null;
    listNetworkInterfaces(): Promise<{ name: string; address: string }[]>;
    getPrimaryScreenSourceId(): Promise<string>;
    /** v1.11 (IPC `labmaster:list-capture-sources`): màn hình (màn hình chính trước) + cửa sổ, bỏ cửa sổ của Admin App. */
    listCaptureSources?(): Promise<CaptureSource[]>;
    /** v1.11: mở (hoặc đưa về chế độ vẽ) lớp bút vẽ trên màn hình `displayId` (không khớp → màn hình chính). */
    overlayOpen?(displayId?: string): Promise<boolean>;
    overlayClose?(): Promise<void>;
    /** v1.11: lớp vẽ / thanh công cụ → main (OverlayCmd – lib/strokes.ts). */
    overlaySend?(cmd: unknown): void;
    onOverlayEvent?(cb: (cmd: unknown) => void): () => void;
    onOverlayClosed?(cb: () => void): () => void;
    /** v1.8.5: trả số máy khác mạng được gửi thẳng (bản cũ: void). */
    broadcastStart(nicAddress: string, group: string, port: number, unicastTargets?: string[]): Promise<number | void>;
    broadcastFrame(jpeg: ArrayBuffer): void;
    broadcastStop(): Promise<void>;
    /** v1.8.1 (docs/01 Mục 7.2): mở socket gửi thẳng, trả IPv4 của máy này + cổng (gửi kèm REST broadcast/start). */
    broadcastPrepare?(): Promise<{ hosts: string[]; port: number }>;
    /** v1.8.1: cập nhật IP các máy nhận (máy khác mạng được gửi thẳng) mà không mở lại socket. */
    broadcastSetTargets?(targets: string[]): Promise<number | void>;
    appVersion(): Promise<string>;
    /** v1.22: ảnh màn hình chính (JPEG 1280×720) + tên máy – app giảng viên gửi cho quản trị viên. Bản cũ không có. */
    captureStaffScreen?(): Promise<{ jpeg: ArrayBuffer; host: string } | null>;
    /** v1.12 (IPC `labmaster:clipboard-read-text`): văn bản trong clipboard máy giảng viên, cắt ở 65 536 ký tự. Bản cũ không có. */
    clipboardReadText?(): Promise<{ text: string; truncated: boolean }>;
    /** v1.12 (IPC `labmaster:clipboard-write-text`): ghi văn bản vào clipboard máy giảng viên (≤ 65 536 ký tự). */
    clipboardWriteText?(text: string): Promise<boolean>;
    /** v1.6 F4 (IPC `report:pdf`): printToPDF trang hiện tại (CSS in A4) → hộp thoại lưu. Bản cũ không có. */
    saveReportPdf?(defaultFileName: string, kind?: 'session' | 'exam'): Promise<{ saved: boolean; path?: string }>;
    onBeforeQuit(cb: () => void): () => void;
    /** v1.10 (IPC `workspace-pick-folder`): chọn thư mục đề; main đọc đệ quy (bỏ node_modules, .git, bin, obj, .vs),
     *  ≤ 2 000 file / 50 MB. Hủy → null; vượt giới hạn / lỗi đọc → { error }. */
    workspacePickFolder?(): Promise<{ name: string; files: { path: string; data: ArrayBuffer }[] } | { error: string } | null>;
    /** v1.10 (IPC `workspace-pick-zip`): chọn 1 file .zip đề (≤ 50 MB). `name` = tên file (kèm .zip). */
    workspacePickZip?(): Promise<{ name: string; data: ArrayBuffer } | { error: string } | null>;
    /** v1.10 (IPC `workspace-save-dir`): hỏi thư mục → giải nén submissions.zip vào `<thư mục>/<suggestedName>/`. */
    workspaceSaveAll?(req: { suggestedName: string; data: ArrayBuffer }): Promise<{ saved: boolean; path?: string; count?: number; error?: string }>;
    /** v1.10: mở thư mục vừa lưu bài nộp bằng Explorer (chỉ thư mục do workspaceSaveAll tạo). Trả '' khi thành công. */
    workspaceOpenFolder?(dir: string): Promise<string>;
  }
  interface Window {
    /** Chỉ tồn tại khi chạy trong Electron (preload.ts). */
    labmaster?: LabmasterBridge;
  }
}
