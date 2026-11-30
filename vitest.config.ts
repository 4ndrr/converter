import path from 'node:path'
import { defineConfig } from 'vitest/config'

// Unit tests for the conversion logic (no browser needed): `npm test`
export default defineConfig({
  resolve: { alias: { '@': path.resolve(__dirname, './src') } },
  test: { environment: 'happy-dom', include: ['src/**/*.test.ts'] },
})
