import { defineConfig, loadEnv } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { fileURLToPath, URL } from 'node:url'

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), 'HES_')
  const backend = env.HES_BACKEND_URL || 'http://127.0.0.1:8766'

  return {
    base: './',
    build: {
      rollupOptions: {
        output: {
          manualChunks(id) {
            if (/\/node_modules\/(react|react-dom|scheduler)\//.test(id)) return 'react-vendor'
            if (/\/node_modules\/(motion|framer-motion|motion-dom|motion-utils)\//.test(id)) return 'motion-vendor'
            if (id.includes('/node_modules/@radix-ui/')) return 'radix-ui'
            if (id.includes('/node_modules/lucide-react/')) return 'icons'
          },
        },
      },
    },
    plugins: [react(), tailwindcss()],
    resolve: { alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) } },
    server: {
      proxy: {
        '/api': backend,
        '/health': backend,
        '/result': backend,
      },
    },
  }
})
