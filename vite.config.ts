import path from 'path';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { viteSingleFile } from 'vite-plugin-singlefile';

// `npm run build:single` 会把脚本、字体、棋谱全部塞进一个 HTML，双击就能玩
export default defineConfig(({ mode }) => {
  const single = mode === 'single';
  return {
    base: './',
    server: { port: 3000, host: '0.0.0.0' },
    plugins: [react(), ...(single ? [viteSingleFile()] : [])],
    build: { outDir: single ? 'dist-single' : 'dist', chunkSizeWarningLimit: 4000, ...(single ? { assetsInlineLimit: 1e8 } : {}) },
    resolve: { alias: { '@': path.resolve(__dirname, '.') } },
  };
});
