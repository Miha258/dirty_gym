import { api, ApiError } from '../../sync/api.ts'
import { attempt } from '../../sync/service.ts'

export interface NewPost { id: string; name: string; photo: string; author_score: number | null; author_comment: string | null }
export interface Comment { name: string; score: number; comment: string; me: boolean }
/** votes і average — лише чужі оцінки; author_score автор ставить собі сам, у середню вона не входить */
export interface Post { id: string; name: string; author: string; mine: boolean; votes: number; average: number; author_score: number | null; author_comment: string | null; my_score: number | null; comments: Comment[]; video: boolean }
export type DatedPost = Post & { created_at: string }

export const photoUrl = (id: string) => `/api/dirt/${id}/photo`
export const loadPosts = async () => (await api<{ posts: DatedPost[] }>('GET', '/dirt')).posts
export const videoUrl = (id: string) => `/api/dirt/${id}/video`

/** XMLHttpRequest, бо fetch не показує, скільки вже надіслано */
const sendVideo = (video: Blob, onProgress: (share: number) => void, signal: AbortSignal) => new Promise<string>((ok, fail) => {
  const x = new XMLHttpRequest()
  x.open('POST', '/api/dirt/videos')
  x.setRequestHeader('content-type', 'video/mp4')
  x.responseType = 'json'
  x.upload.onprogress = (e) => e.lengthComputable && onProgress(e.loaded / e.total)
  x.onload = () => { const b = x.response as { key?: string; error?: string } | null; if (x.status === 200 && b?.key) ok(b.key); else fail(new ApiError(x.status, b?.error ?? 'Сервер тимчасово недоступний')) }
  x.onerror = x.onabort = () => fail(new Error('network'))
  signal.addEventListener('abort', () => x.abort())
  x.send(video)
})
/** Якщо зв'язок зник уже після завантаження, повторна спроба не надсилає відео знову. Сервер тримає його годину. */
const sent = new WeakMap<Blob, { key: string; at: number }>()
export interface Upload { video: Blob; onProgress: (share: number) => void; signal: AbortSignal }

export const addPost = (d: NewPost, up?: Upload) => attempt(async () => {
  if (!up) return void await api('POST', '/dirt', d)
  const old = sent.get(up.video)
  const key = old && Date.now() - old.at < 30 * 60_000 ? old.key : await sendVideo(up.video, up.onProgress, up.signal)
  sent.set(up.video, { key, at: old?.key === key ? old.at : Date.now() })
  if (up.signal.aborted) return
  try { await api('POST', '/dirt', { ...d, video: key }) } catch (e) { if (e instanceof ApiError && e.status < 500) sent.delete(up.video); throw e }
})
export const ratePost = (id: string, score: number, comment: string) => attempt(async () => { await api('PUT', `/dirt/${id}/score`, { score, comment }) })
export const removePost = (id: string) => attempt(async () => { await api('DELETE', `/dirt/${id}`) })
