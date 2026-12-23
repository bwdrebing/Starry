import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

export default defineConfig({
  plugins: [react()],
  base: process.env.VITE_BASE ?? '/Starry/',
  // Node unit tests (Vitest). The Playwright snapshot suite lives in tests/.
  test: {
    include: ['src/**/*.test.js'],
  },
})
