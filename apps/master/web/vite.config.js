// Cấu hình Vite cho giao diện Master. Bản build (dist/) được Master phục vụ trực tiếp.
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

export default defineConfig({
  plugins: [react(), tailwindcss()],
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    // CSP của Master chỉ cho script/style từ file ('self'): không chèn polyfill nội tuyến.
    modulePreload: { polyfill: false },
    assetsInlineLimit: 0,
  },
  server: {
    port: 5173,
    // npm run dev:web: gọi API qua Master đang chạy ở cổng 8080.
    proxy: { '/api': 'http://localhost:8080' },
  },
});
