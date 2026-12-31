import { useCallback, useEffect, useRef, useState } from 'react'
import { api, ApiError } from '../../sync/api.ts'
import { attempt, syncNow } from '../../sync/service.ts'

export interface NewPost { id: string; name: string; photo: string; author_score: number | null; author_comment: string | null }
export interface Comment { name: string; score: number; comment: string; me: boolean }
/** votes і average — лише чужі оцінки; author_score автор ставить собі сам, у середню вона не входить */
export interface Post { id: string; name: string; author: string; mine: boolean; votes: number; average: number; author_score: number | null; author_comment: string | null; my_score: number | null; comments: Comment[] }

export const photoUrl = (id: string) => `/api/dirt/${id}/photo`
export const addPost = (d: NewPost) => attempt(async () => { await api('POST', '/dirt', d) })
export const ratePost = (id: string, score: number, comment: string) => attempt(async () => { await api('PUT', `/dirt/${id}/score`, { score, comment }) })
export const removePost = (id: string) => attempt(async () => { await api('DELETE', `/dirt/${id}`) })

const REFRESH_MS = 15_000
/** Рейтинг оновлюється, поки екран відкритий */
export function usePosts() {
  const [posts, setPosts] = useState<(Post & { created_at: string })[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const turn = useRef(0)
  const reload = useCallback(async () => {
    // Повільна стара відповідь не має перекрити новішу
    const mine = ++turn.current
    try {
      const data = await api<{ posts: (Post & { created_at: string })[] }>('GET', '/dirt')
      if (mine === turn.current) { setPosts(data.posts); setError(null) }
    } catch (e) {
      if (mine !== turn.current) return
      if (e instanceof ApiError && e.status === 401) void syncNow()
      setError(e instanceof ApiError ? e.message : 'Немає зв’язку. Рейтинг працює лише з інтернетом.')
    }
  }, [])
  useEffect(() => {
    void reload()
    const tick = () => void (document.visibilityState === 'visible' && reload())
    const timer = setInterval(tick, REFRESH_MS)
    document.addEventListener('visibilitychange', tick)
    return () => { turn.current++; clearInterval(timer); document.removeEventListener('visibilitychange', tick) }
  }, [reload])
  return { posts, error, reload }
}
