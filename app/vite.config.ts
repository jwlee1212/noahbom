import { fileURLToPath } from 'node:url';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: { '@noahbom/engine': fileURLToPath(new URL('../engine/src/index.ts', import.meta.url)) },
  },
  server: {
    port: 5173,
    fs: { allow: ['..'] },
    // 개발 중에는 같은 주소(5173)로 서버 API를 부른다. 쿠키·CSRF가 같은 출처에서 동작한다.
    proxy: { '/api': { target: process.env.NOA_API_URL || 'http://localhost:8080', changeOrigin: false } },
  },
  worker: { format: 'es' },
});
