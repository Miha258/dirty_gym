import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { VitePWA } from 'vite-plugin-pwa'

const api = { '/api': process.env.API_URL ?? 'http://localhost:3100' }

export default defineConfig({
  define: { __BUILD__: JSON.stringify(new Date().toISOString()) },
  server: { proxy: api },
  preview: { proxy: api },
  plugins: [
    react(),
    tailwindcss(),
    VitePWA({
      // Нова версія чекає, поки користувач сам її застосує: не перезавантажуємо посеред підходу.
      registerType: 'prompt',
      includeAssets: ['icon.svg', 'apple-touch-icon.png'],
      manifest: {
        id: '/',
        name: 'Dirty Gym',
        short_name: 'Dirty Gym',
        description: 'Щоденник силових: підхід одним дотиком, порада з вагою, результати братви',
        lang: 'uk',
        start_url: '/app',
        // Повні картки в системному вікні встановлення на Android
        screenshots: ['today', 'progress'].map((n) => ({ src: `landing/${n}.webp`, sizes: '780x1500', type: 'image/webp', form_factor: 'narrow' })),
        display: 'standalone',
        orientation: 'portrait',
        background_color: '#071229',
        theme_color: '#071229',
        icons: [
          { src: 'icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'icon-512.png', sizes: '512x512', type: 'image/png' },
          { src: 'icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      workbox: { importScripts: ['push-sw.js'], globPatterns: ['**/*.{js,css,html,svg,png}'], globIgnores: ['push-sw.js'], navigateFallback: '/index.html', navigateFallbackDenylist: [/^\/api\//] },
    }),
  ],
})
