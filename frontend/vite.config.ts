import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwind from '@tailwindcss/vite'

const dir = (path: string) => fileURLToPath(new URL(path, import.meta.url))

export default defineConfig({
  root: dir('./'),
  build: { license: { fileName: 'THIRD-PARTY-NOTICES.txt' } },
  plugins: [react(), tailwind()],
  server: {
    fs: { allow: [dir('./'), dir('../node_modules')] },
    allowedHosts: [
      new URL(process.env.PUBLIC_URL || 'http://localhost:3000').hostname,
      '.trycloudflare.com',
    ],
  },
})
