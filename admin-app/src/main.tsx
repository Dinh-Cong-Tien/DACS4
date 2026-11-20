import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import { configureHttp } from './api/http';
import '@fontsource-variable/inter/wght.css';
import '@fontsource-variable/jetbrains-mono/wght.css';
import './index.css';
import './lib/theme';

configureHttp();

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
