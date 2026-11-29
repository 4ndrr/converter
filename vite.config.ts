import path from 'node:path'
import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: { '@': path.resolve(__dirname, './src') },
  },
  // ffmpeg.wasm start zijn eigen worker via new URL(..., import.meta.url); niet voorbundelen.
  optimizeDeps: { exclude: ['@ffmpeg/ffmpeg', '@ffmpeg/util'] },
  worker: { format: 'es' },
  // heic2any, mammoth en de pdf.js-worker zijn groot maar worden pas geladen als je ze nodig hebt.
  build: { chunkSizeWarningLimit: 1500 },
})
