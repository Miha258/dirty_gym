/**
 * Cloudflare Worker перед приватним бакетом R2. Пускає лише за посиланням, яке підписав API
 * (server/src/photos/link.ts), і тримає фото в кеші Cloudflare.
 */
interface Env {
  PHOTOS: { get(key: string): Promise<{ body: ReadableStream } | null> }
  SIGNING_KEY: string
}
const encoder = new TextEncoder()
const deny = (status: number) => new Response(null, { status, headers: { 'Cache-Control': 'no-store' } })

async function signed(key: string, exp: string, sig: string, secret: string): Promise<boolean> {
  const hmac = await crypto.subtle.importKey('raw', encoder.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['verify'])
  const bytes = Uint8Array.from(atob(sig.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0))
  return crypto.subtle.verify('HMAC', hmac, bytes, encoder.encode(`${key}:${exp}`))
}

export default {
  async fetch(req: Request, env: Env, ctx: { waitUntil(p: Promise<unknown>): void }): Promise<Response> {
    if (req.method !== 'GET') return deny(405)
    if (!env.SIGNING_KEY) return deny(500)
    const url = new URL(req.url)
    const key = url.pathname.slice(1)
    const [exp, sig] = [url.searchParams.get('exp') ?? '', url.searchParams.get('sig') ?? '']
    if (!/^[\w-]+\.jpg$/.test(key) || !/^\d{1,12}$/.test(exp) || !/^[\w-]{43}$/.test(sig)) return deny(403)
    if (Number(exp) * 1000 < Date.now() || !(await signed(key, exp, sig, env.SIGNING_KEY))) return deny(403)

    // Ключ кешу без підпису: інакше кожне нове посилання читало б бакет знову
    const cache = (caches as unknown as { default: Cache }).default
    const cacheKey = new Request(url.origin + url.pathname)
    let photo = await cache.match(cacheKey)
    if (!photo) {
      const object = await env.PHOTOS.get(key)
      if (!object) return deny(404)
      photo = new Response(object.body, { headers: { 'Content-Type': 'image/jpeg', 'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'public, max-age=86400' } })
      ctx.waitUntil(cache.put(cacheKey, photo.clone()))
    }
    const res = new Response(photo.body, photo)
    res.headers.set('Cache-Control', 'private, max-age=86400, immutable')
    return res
  },
}
