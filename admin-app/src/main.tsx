import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import { configureHttp } from './api/http';
import OverlayApp from './overlay/OverlayApp';
import ToolbarApp from './overlay/ToolbarApp';
import '@fontsource-variable/inter/wght.css';
import '@fontsource-variable/jetbrains-mono/wght.css';
import './index.css';
import './lib/theme';

// v1.11 (docs/06 Mục 9.3): cửa sổ lớp bút vẽ / thanh công cụ dùng chung bản build, phân biệt bằng hash route
// (main.ts loadRenderer). Hai cửa sổ này không đăng nhập, không gọi REST / STOMP.
const hash = window.location.hash;
const root = ReactDOM.createRoot(document.getElementById('root')!);

if (hash.startsWith('#/overlay-toolbar')) {
  root.render(<ToolbarApp />);
} else if (hash.startsWith('#/overlay')) {
  root.render(<OverlayApp />);
} else {
  configureHttp();
  root.render(
    <React.StrictMode>
      <App />
    </React.StrictMode>,
  );
}
