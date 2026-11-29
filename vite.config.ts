import path from 'node:path'
import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

const ISOLATION_HEADERS = {
  'Cross-Origin-Opener-Policy': 'same-origin',
  'Cross-Origin-Embedder-Policy': 'require-corp',
}

export default defineConfig({
  // Relative paths: the same build works at 4ndrr.github.io/converter/ and at the root of a custom domain.
  base: './',
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: { '@': path.resolve(__dirname, './src') },
  },
  // ffmpeg.wasm starts its own worker via new URL(..., import.meta.url); don't pre-bundle it.
  optimizeDeps: { exclude: ['@ffmpeg/ffmpeg', '@ffmpeg/util', '@jsquash/avif'] },
  worker: { format: 'es' },
  // heic2any, mammoth and the pdf.js worker are large but only load when needed.
  build: { chunkSizeWarningLimit: 1500 },
  // Cross-origin isolation, so SharedArrayBuffer (multi-threaded ffmpeg) works in dev too.
  server: { headers: ISOLATION_HEADERS },
  preview: { headers: ISOLATION_HEADERS },
})
