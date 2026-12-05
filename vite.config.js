import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.dirname(fileURLToPath(import.meta.url))

// host: true makes the dev server reachable from a phone on the same network.
// In dev, "/" redirects to /park.html (vercel.json does the same on the deployed site).
export default defineConfig({
  plugins: [
    react(),
    {
      name: 'park-at-root',
      configureServer(server) {
        server.middlewares.use((req, res, next) => {
          if (req.url === '/' || req.url === '/index.html') {
            res.statusCode = 302
            res.setHeader('Location', '/park.html')
            res.end()
          } else next()
        })
      },
    },
  ],
  server: { host: true },
  build: {
    rollupOptions: { input: { park: path.resolve(root, 'park.html') } },
  },
})
