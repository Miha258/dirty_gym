// Підключається до service worker (vite.config.ts → importScripts)
const safari = /^((?!chrome|chromium|android|firefox).)*safari/i.test(navigator.userAgent)
const windows = () => clients.matchAll({ type: 'window', includeUncontrolled: true })
const SISTERS = [['твоїй братві', 'твоєму сестринстві'], ['окажи братві', 'окажи сестрам'], ['братву', 'сестринство'], ['братві', 'сестринстві']]

self.addEventListener('push', (event) => {
  const m = event.data?.json() ?? {}
  event.waitUntil((async () => {
    const open = await windows()
    open.forEach((c) => c.postMessage({ type: 'push', kind: m.kind }))
    // У відкритому додатку заявку показує вікно з кнопками. Safari за «тихі» сповіщення відбирає дозвіл, тому там показуємо завжди.
    if (m.kind === 'request' && !safari && open.some((c) => c.visibilityState === 'visible')) return
    // Жіноча версія каже «сестринство» (ті самі заміни в src/ui/look.ts)
    const her = await caches.match('/her', { cacheName: 'look' }).catch(() => null)
    const say = (text) => (her ? SISTERS.reduce((t, [a, b]) => t?.replaceAll(a, b), text) : text)
    await self.registration.showNotification(say(m.title) ?? 'Dirty Gym', {
      body: say(m.body), tag: m.tag, icon: her ? '/her/icon-192.png' : '/icon-192.png', data: m, lang: 'uk',
      // «Завершено» заміняє «у залі», але має дзенькнути знову
      renotify: m.kind === 'gym',
      actions: m.kind === 'request' ? [{ action: 'accept', title: 'Прийняти' }, { action: 'decline', title: 'Відхилити' }] : [],
    })
  })())
})

self.addEventListener('notificationclick', (event) => {
  const m = event.notification.data ?? {}
  event.notification.close()
  event.waitUntil((async () => {
    if (event.action && m.from) {
      const r = await fetch(`/api/bros/requests/${m.from}/${event.action}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' }).catch(() => null)
      // Не вдалося (немає зв'язку або сесії) — відкриваємо додаток, заявка чекає там
      if (r?.ok) return (await windows()).forEach((c) => c.postMessage({ type: 'push', kind: m.kind }))
    }
    const url = m.url ?? '/app'
    const [open] = await windows()
    if (!open) return clients.openWindow(url)
    await open.focus().catch(() => {})
    open.postMessage({ type: 'open', url })
  })())
})

// Одноразовий перехід: версії до появи /app чекали на кнопку «Оновити» й могли не оновитися ніколи.
// Нічого не губиться: підходи вже в базі на пристрої.
const ROUTES = 'routes-app'
self.addEventListener('install', (event) => {
  event.waitUntil((async () => { if (self.registration.active && !(await caches.has(ROUTES))) await self.skipWaiting() })())
})
self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    if (await caches.has(ROUTES)) return
    await caches.open(ROUTES)
    // Без await: навігація сама чекає, доки завершиться активація
    for (const c of await clients.matchAll({ type: 'window' })) c.navigate(c.url).catch(() => {})
  })())
})
