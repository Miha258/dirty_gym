import { BASE } from '../../base.ts'
import { useCallback, useEffect, useRef, useState } from 'react'
import { api, ApiError } from '../../sync/api.ts'
import { attempt, syncNow } from '../../sync/service.ts'

export interface GroupRef { id: string; name: string }
export interface GroupDumbbell { id: string; name: string; author: string; mine: boolean; created_at: string; votes: number; average: number; my_score: number | null }
export interface Group extends GroupRef {
  code: string
  admin: boolean
  members: { id: string; nickname: string; me: boolean; admin: boolean }[]
  dumbbells: GroupDumbbell[]
}

const base = '/dumbbell-groups'
export const photoUrl = (group: string, id: string) => `/api${base}/${group}/dumbbells/${id}/photo`
export const myGroups = async () => (await api<{ groups: GroupRef[] }>('GET', base)).groups
export const createGroup = (name: string, nickname: string) => api<{ id: string }>('POST', base, { name, nickname })
export const joinGroup = (code: string, nickname: string) => api<{ id: string }>('POST', `${base}/join`, { code, nickname })
export const addToGroup = (group: string, d: { id: string; name: string; photo: string; score: number }) => attempt(async () => { await api('POST', `${base}/${group}/dumbbells`, d) })
export const rateInGroup = (group: string, id: string, score: number) => attempt(async () => { await api('PUT', `${base}/${group}/dumbbells/${id}/score`, { score }) })
export const removeFromGroup = (group: string, id: string) => attempt(async () => { await api('DELETE', `${base}/${group}/dumbbells/${id}`) })
export const removeMember = (group: string, id: string) => attempt(async () => { await api('DELETE', `${base}/${group}/members/${id}`) })
export const rotateCode = (group: string) => attempt(async () => { await api('POST', `${base}/${group}/code`, {}) })

export interface Participant { id: string; nickname: string; me: boolean; shares: boolean; workouts: number | null; tonnage: number | null; photos: number; average: number | null }
export const shareTraining = (group: string, training: boolean) => attempt(async () => { await api('PUT', `${base}/${group}/sharing`, { training }) })
export const useGroup = (id: string) => useLive<Group>(`${base}/${id}`)
export const useDashboard = (id: string, days: string) => useLive<{ days: number; members: Participant[] }>(`${base}/${id}/dashboard?days=${days}`)

const REFRESH_MS = 15_000
/** Дані оновлюються, поки екран відкритий. gone: групи вже немає або тебе з неї вилучили. */
function useLive<T>(path: string) {
  const [state, setState] = useState<{ path: string; data: T } | null>(null)
  const [error, setError] = useState<'offline' | 'gone' | string | null>(null)
  const turn = useRef(0)
  const reload = useCallback(async () => {
    // Повільна стара відповідь не має перекрити новішу
    const mine = ++turn.current
    try {
      const data = await api<T>('GET', path)
      if (mine === turn.current) { setState({ path, data }); setError(null) }
    } catch (e) {
      if (mine !== turn.current) return
      if (e instanceof ApiError && e.status === 401) void syncNow()
      setError(e instanceof ApiError ? (e.status === 404 ? 'gone' : e.message) : 'offline')
    }
  }, [path])
  useEffect(() => {
    void reload()
    const tick = () => void (document.visibilityState === 'visible' && reload())
    const timer = setInterval(tick, REFRESH_MS)
    document.addEventListener('visibilitychange', tick)
    return () => { turn.current++; clearInterval(timer); document.removeEventListener('visibilitychange', tick) }
  }, [reload])
  return { data: state?.path === path ? state.data : null, error, reload }
}

// Код із посилання переживає вхід і підтвердження email, які відкривають інші сторінки
const PENDING = 'pendingJoin'
export const pendingCode = () => localStorage.getItem(PENDING)
export const clearPending = () => localStorage.removeItem(PENDING)
/** Код у частині після #, бо її браузер не надсилає серверу й вона не потрапляє в журнали */
export function takeCodeFromLink() {
  const code = /^#join=([\w-]{4,40})$/.exec(location.hash)?.[1]
  if (!code) return
  localStorage.setItem(PENDING, code)
  history.replaceState(history.state, '', location.pathname)
}
export const inviteLink = (code: string) => `${location.origin}${BASE}/dumbbells#join=${code}`
