// Đặt giao diện (tối / sáng / theo hệ thống) lên <html> TRƯỚC khi vẽ lần đầu để không nháy màu.
// File script ngoài (không inline) vì CSP bản đóng gói chỉ cho script-src 'self'. Giữ khớp lib/theme.ts.
(function () {
  var pref = 'dark';
  try {
    var raw = localStorage.getItem('labmaster.settings');
    if (raw) pref = JSON.parse(raw).theme || 'dark';
  } catch (e) {
    /* bộ nhớ bị chặn */
  }
  var dark = pref === 'system' ? !window.matchMedia || window.matchMedia('(prefers-color-scheme: dark)').matches : pref !== 'light';
  document.documentElement.setAttribute('data-theme', dark ? 'dark' : 'light');
})();
