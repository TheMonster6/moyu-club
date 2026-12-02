import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
export default defineConfig({
  base: './',
  plugins: [react()],
  server: {
    host: '127.0.0.1',
    port: 5173,
    proxy: {
      '/downloads': { target: 'http://127.0.0.1:4174', changeOrigin: false },
      '/api': { target: 'http://127.0.0.1:4174', changeOrigin: false },
      '/ws': { target: 'ws://127.0.0.1:4174', ws: true },
    },
  },
  build: {
    outDir: process.env.MOYU_DIST || 'dist',
    chunkSizeWarningLimit: 900,
  },
})
