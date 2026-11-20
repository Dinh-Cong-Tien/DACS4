/** Biểu tượng LabMaster: khiên lục giác viền cyan neon, lưới 2×2 màn hình, 1 màn hình đang hoạt động. */
export function LogoMark({ size = 28 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" fill="none" aria-hidden className="shrink-0">
      <path d="M16 1.8 28.3 8.9v14.2L16 30.2 3.7 23.1V8.9Z" fill="rgb(var(--accent) / 0.12)" stroke="rgb(var(--accent))" strokeWidth="1.6" strokeLinejoin="round" />
      <rect x="9.5" y="10" width="5.6" height="4.4" rx="1" fill="rgb(var(--accent))" />
      <rect x="16.9" y="10" width="5.6" height="4.4" rx="1" fill="rgb(var(--accent) / 0.45)" />
      <rect x="9.5" y="16.2" width="5.6" height="4.4" rx="1" fill="rgb(var(--accent) / 0.45)" />
      <rect x="16.9" y="16.2" width="5.6" height="4.4" rx="1" fill="rgb(var(--ok))" />
    </svg>
  );
}
