import path from 'node:path'
import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: { '@': path.resolve(__dirname, './src') },
  },
  // ffmpeg.wasm starts its own worker via new URL(..., import.meta.url); don't pre-bundle it.
  optimizeDeps: { exclude: ['@ffmpeg/ffmpeg', '@ffmpeg/util'] },
  worker: { format: 'es' },
  // heic2any, mammoth and the pdf.js worker are large but only load when needed.
  build: { chunkSizeWarningLimit: 1500 },
})
