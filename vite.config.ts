import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { fileURLToPath, URL } from 'node:url'
import { defineConfig } from 'vite'

const satnogsProxy = {
  '/satnogs': {
    target: 'https://db.satnogs.org',
    changeOrigin: true,
    rewrite: (path: string) => path.replace(/^\/satnogs/, ''),
  },
}

export default defineConfig({
  base: './',
  plugins: [react(), tailwindcss()],
  server: { proxy: satnogsProxy },
  preview: { proxy: satnogsProxy },
  resolve: {
    alias: {
      'satellite.js': fileURLToPath(new URL('./src/lib/satelliteApi.ts', import.meta.url)),
    },
  },
})
