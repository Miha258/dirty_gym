import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import worker from '../../deploy/photos-worker/worker.ts'
import { photoLink } from '../../server/src/photos/link.ts'

const [BASE, SECRET, KEY] = ['https://img.example.com', 'secret', '3f2b8c1e-0000-4000-8000-000000000001.jpg']
const NOW = Date.UTC(2027, 0, 1, 10, 30)

describe('посилання на фото', () => {
  let stored: Map<string, Response>
  let reads: number
  const open = async (link: string, method = 'GET', secret = SECRET) => {
    const work: Promise<unknown>[] = []
    const env = { SIGNING_KEY: secret, PHOTOS: { get: async (k: string) => (reads++, k === KEY ? { body: new Response('jpeg').body! } : null) } }
    const res = await worker.fetch(new Request(link, { method }), env, { waitUntil: (p) => void work.push(p) })
    await Promise.all(work)
    return res
  }
  beforeEach(() => {
    stored = new Map()
    reads = 0
    vi.useFakeTimers({ now: NOW, toFake: ['Date'] })
    vi.stubGlobal('caches', { default: { match: async (r: Request) => stored.get(r.url)?.clone(), put: async (r: Request, res: Response) => void stored.set(r.url, new Response(await res.text(), res)) } })
  })
  afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals() })

  it('Worker приймає посилання від API й читає бакет один раз', async () => {
    const res = await open(photoLink(BASE, SECRET, KEY))
    expect([res.status, res.headers.get('content-type'), res.headers.get('x-content-type-options'), await res.text()]).toEqual([200, 'image/jpeg', 'nosniff', 'jpeg'])
    expect(res.headers.get('cache-control')).toContain('private')
    vi.setSystemTime(NOW + 3_600_000)
    expect(await (await open(photoLink(BASE, SECRET, KEY))).text()).toBe('jpeg')
    expect(reads).toBe(1)
  })
  it('протягом години посилання однакове, діє від однієї до двох годин', async () => {
    const link = photoLink(BASE, SECRET, KEY)
    expect(photoLink(BASE, SECRET, KEY, NOW + 29 * 60_000)).toBe(link)
    vi.setSystemTime(NOW + 89 * 60_000)
    expect((await open(link)).status).toBe(200)
    vi.setSystemTime(NOW + 91 * 60_000)
    expect((await open(link)).status, 'строк минув, хоча фото є в кеші').toBe(403)
  })
  it('підроблене не відкривається, навіть якщо фото вже в кеші', async () => {
    const good = new URL(photoLink(BASE, SECRET, KEY))
    await open(good.href)
    const change = (f: (u: URL) => void) => { const u = new URL(good); f(u); return u.href }
    const bad = [`${BASE}/${KEY}`, change((u) => u.searchParams.set('exp', '99999999999')), change((u) => (u.pathname = '/other.jpg')), change((u) => u.searchParams.set('sig', 'A'.repeat(43))),
      change((u) => u.searchParams.set('sig', '!')), change((u) => (u.pathname = `/x/${KEY}`)), photoLink(BASE, 'інший ключ', KEY)]
    for (const link of bad) expect((await open(link)).status, link).toBe(403)
    expect((await open(good.href, 'POST')).status).toBe(405)
    expect((await open(good.href, 'GET', '')).status, 'Worker без ключа').toBe(500)
    expect((await open(photoLink(BASE, SECRET, 'missing.jpg'))).status).toBe(404)
  })
})
