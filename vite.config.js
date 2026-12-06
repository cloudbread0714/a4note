import { defineConfig } from 'vite'

// Electron 이 file:// 로 여므로 상대 경로로 빌드
export default defineConfig({
  base: './',
  build: { outDir: 'dist', emptyOutDir: true, chunkSizeWarningLimit: 2000 },
  server: { port: 5183, strictPort: true },
})
