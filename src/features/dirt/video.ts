import { frame } from './photo.ts'

export const MAX_SECONDS = 60
export const MAX_VIDEO_BYTES = 100_000_000
export const isVideo = (f: File) => f.type.startsWith('video/') || /\.(mov|mp4|m4v)$/i.test(f.name)
/** Помилка, яку можна показати людині */
export class VideoError extends Error {}

/**
 * Телефон пише в MOV і MP4 координати зйомки, модель і дату. Перейменовуємо ці блоки на «free»: програвачі їх пропускають,
 * а розміри й зсуви не змінюються, тож перекодовувати відео не треба. Затираємо і вміст, щоб його не можна було прочитати.
 */
const PRIVATE = new Set(['udta', 'meta', 'uuid'])
const typeAt = (v: DataView, at: number) => String.fromCharCode(v.getUint8(at), v.getUint8(at + 1), v.getUint8(at + 2), v.getUint8(at + 3))
function sizeAt(v: DataView, at: number, rest: number): { size: number; head: number } {
  const short = v.getUint32(at)
  const [size, head] = short === 1 ? [Number(v.getBigUint64(at + 8)), 16] : [short || rest, 8]
  if (size < head || size > rest) throw new VideoError('Відео пошкоджене. Спробуй інше.')
  return { size, head }
}
function scrub(v: DataView, from: number, to: number) {
  for (let at = from; at + 8 <= to;) {
    const { size, head } = sizeAt(v, at, to - at)
    const type = typeAt(v, at + 4)
    if (PRIVATE.has(type)) {
      const bytes = new Uint8Array(v.buffer, v.byteOffset)
      bytes.fill(0, at + head, at + size)
      bytes.set([0x66, 0x72, 0x65, 0x65], at + 4)
    } else if (type === 'trak') scrub(v, at + head, at + size)
    at += size
  }
}
export async function withoutPlace(file: Blob): Promise<Blob> {
  const parts: BlobPart[] = []
  let movie = false
  for (let at = 0; at < file.size;) {
    const v = new DataView(await file.slice(at, at + 16).arrayBuffer())
    if (v.byteLength < 16) { if (!at) throw new VideoError('Підходять лише відео MP4 і MOV.'); parts.push(file.slice(at)); break }
    const type = typeAt(v, 4)
    if (!at && type !== 'ftyp') throw new VideoError('Підходять лише відео MP4 і MOV.')
    const { size, head } = sizeAt(v, 0, file.size - at)
    if (type === 'moov' || PRIVATE.has(type)) {
      if (size > 30_000_000) throw new VideoError('Відео пошкоджене. Спробуй інше.')
      const box = await file.slice(at, at + size).arrayBuffer()
      if (type === 'moov') { movie = true; scrub(new DataView(box), head, size) } else scrub(new DataView(box), 0, size)
      parts.push(box)
    } else parts.push(file.slice(at, at + size))
    at += size
  }
  if (!movie) throw new VideoError('Відео пошкоджене. Спробуй інше.')
  return new Blob(parts, { type: 'video/mp4' })
}

/** Перевіряє відео й повертає його без координат разом із кадром для обкладинки */
export async function prepareVideo(file: File): Promise<{ video: Blob; photo: string }> {
  if (file.size > MAX_VIDEO_BYTES) throw new VideoError('Відео завелике: можна до 100 МБ.')
  const video = await withoutPlace(file)
  const url = URL.createObjectURL(video)
  const el = document.createElement('video')
  const once = (event: string) => new Promise<void>((ok, fail) => {
    const timer = setTimeout(() => fail(new Error(event)), 15_000)
    el.addEventListener(event, () => { clearTimeout(timer); ok() }, { once: true })
    el.addEventListener('error', () => { clearTimeout(timer); fail(new Error('error')) }, { once: true })
  })
  try {
    el.muted = true
    el.playsInline = true
    el.preload = 'auto'
    const loaded = once('loadeddata')
    el.src = url
    // iPhone не вантажить кадри, доки відео не запущено; без звуку це дозволено
    void el.play().catch(() => {})
    await loaded
    el.pause()
    if (el.duration > MAX_SECONDS + 1) throw new VideoError(`Відео задовге: можна до ${MAX_SECONDS} секунд.`)
    const sought = once('seeked')
    // Перший кадр часто чорний
    el.currentTime = Math.min(1, (el.duration || 0) / 2)
    await sought
    if (!el.videoWidth) throw new Error('no picture')
    return { video, photo: frame(el, el.videoWidth, el.videoHeight) }
  } finally {
    el.removeAttribute('src')
    el.load()
    URL.revokeObjectURL(url)
  }
}
