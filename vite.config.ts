import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { VitePWA } from 'vite-plugin-pwa'

const api = { '/api': process.env.API_URL ?? 'http://localhost:3100' }

export default defineConfig({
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
        description: 'Швидкий запис підходів, прогресія та рекомендації робочої ваги',
        lang: 'uk',
        start_url: '/',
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
