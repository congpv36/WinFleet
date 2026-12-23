import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App.jsx';
import { applyTheme, resolveTheme } from './hooks/useTheme.js';
import './index.css';

// Gắn giao diện sáng/tối trước khi vẽ để không chớp màu (CSP không cho script nội tuyến trong index.html).
applyTheme(resolveTheme());

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
