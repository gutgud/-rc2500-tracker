import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { fileURLToPath, URL } from 'node:url'
import { defineConfig } from 'vite'

export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: {
      'satellite.js': fileURLToPath(new URL('./src/lib/satelliteApi.ts', import.meta.url)),
    },
  },
})
