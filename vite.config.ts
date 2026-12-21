import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { licenses } from './scripts/licenses.mjs'

export default defineConfig({
  plugins: [react(), licenses()],
  optimizeDeps: {
    include: ['elkjs/lib/elk.bundled.js'],
  },
  build: {
    chunkSizeWarningLimit: 2000,
  },
})
