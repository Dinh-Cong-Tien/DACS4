// Đặt giao diện (tối / sáng / theo hệ thống) lên <html> TRƯỚC khi vẽ lần đầu để không nháy màu.
// File script ngoài (không inline) vì CSP bản đóng gói chỉ cho script-src 'self'. Giữ khớp lib/theme.ts.
(function () {
  var pref = 'dark';
  var font = 'md';
  try {
    var raw = localStorage.getItem('labmaster.settings');
    if (raw) {
      var st = JSON.parse(raw);
      pref = st.theme || 'dark';
      font = st.fontScale || 'md';
      if (st.highContrast) document.documentElement.setAttribute('data-contrast', '');
    }
  } catch (e) {
    /* bộ nhớ bị chặn */
  }
  var dark = pref === 'system' ? !window.matchMedia || window.matchMedia('(prefers-color-scheme: dark)').matches : pref !== 'light';
  document.documentElement.setAttribute('data-theme', dark ? 'dark' : 'light');
  // Cỡ chữ (giữ khớp FONT_SCALE_PX trong lib/settings.ts)
  document.documentElement.style.fontSize = ({ sm: '15px', md: '16px', lg: '17.5px' })[font] || '16px';
})();
