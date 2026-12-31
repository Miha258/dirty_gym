import { useSyncExternalStore } from 'react'
import { db, SYNC_TABLES } from '../db/db.ts'
import { onWrite } from '../db/repo.ts'
import { api, ApiError, NoServerError, remote } from './api.ts'
import { DifferentAccountError, syncOnce } from './engine.ts'

interface Account { id: string; email: string }
export interface ServerOptions { mail: boolean; google: boolean; push: string | null }
export interface SyncState {
  /** none: застосунок працює без бекенду */
  server: 'unknown' | 'none' | 'ready'
  email: string | null
  status: 'idle' | 'syncing' | 'offline' | 'error' | 'conflict'
  error: string | null
  /** Сесія завершилась: дані на пристрої, але треба увійти знову */
  expired: boolean
  lastSync: number | null
  /** На пристрої дані іншого акаунта. Тримається між спробами синхронізації, щоб чужі дані не блимали */
  conflict: boolean
}

// Акаунт пам'ятаємо локально, щоб без мережі не показувати форму входу
const ACCOUNT_KEY = 'account'
let account: Account | null = JSON.parse(localStorage.getItem(ACCOUNT_KEY) ?? 'null')
let state: SyncState = { server: account ? 'ready' : 'unknown', email: account?.email ?? null, status: 'idle', error: null, expired: false, lastSync: null, conflict: false }
const subs = new Set<() => void>()
const set = (p: Partial<SyncState>) => {
  state = { ...state, ...p }
  subs.forEach((f) => f())
}
export const useSync = () => useSyncExternalStore((f) => (subs.add(f), () => void subs.delete(f)), () => state)

function setAccount(a: Account | null, expired = false) {
  account = a
  if (a) localStorage.setItem(ACCOUNT_KEY, JSON.stringify(a))
  else localStorage.removeItem(ACCOUNT_KEY)
  set({ server: 'ready', email: a?.email ?? null, expired, status: 'idle', error: null, conflict: false })
}

let running = false
let again = false
let writeTimer: ReturnType<typeof setTimeout> | undefined
let retryTimer: ReturnType<typeof setTimeout> | undefined
let retryDelay = 15_000

/** Сервер міг просто перемикатися на інший вузол: пробуємо самі, без дій користувача. */
function retryLater() {
  clearTimeout(retryTimer)
  retryTimer = setTimeout(() => void syncNow(), retryDelay)
  retryDelay = Math.min(retryDelay * 2, 300_000)
}

export async function syncNow(): Promise<void> {
  if (state.server === 'none') return
  if (!navigator.onLine) return set({ status: 'offline' })
  if (running) return void (again = true)
  running = true
  clearTimeout(retryTimer)
  try {
    if (!account) {
      if (state.server === 'ready') return
      setAccount((await api<{ user: Account }>('GET', '/auth/me')).user)
    }
    set({ status: 'syncing', error: null })
    await syncOnce(db, remote, account!.id)
    retryDelay = 15_000
    set({ status: 'idle', lastSync: Date.now(), conflict: false })
  } catch (e) {
    if (e instanceof NoServerError) set({ server: 'none', status: 'idle' })
    else if (e instanceof ApiError && e.status === 401) setAccount(null, account !== null)
    else if (e instanceof DifferentAccountError) set({ status: 'conflict', error: e.message, conflict: true })
    else {
      const offline = !navigator.onLine || !(e instanceof ApiError)
      set({ status: offline ? 'offline' : 'error', error: e instanceof Error ? e.message : String(e) })
      // 400 повтором не виправити
      if (!(e instanceof ApiError) || e.status >= 500 || e.status === 429) retryLater()
    }
  } finally {
    running = false
    if (again) {
      again = false
      void syncNow()
    }
  }
}

export function startSync() {
  void syncNow()
  onWrite(() => {
    clearTimeout(writeTimer)
    writeTimer = setTimeout(() => void syncNow(), 3000)
  })
  addEventListener('online', () => void syncNow())
  addEventListener('offline', () => set({ status: 'offline' }))
  document.addEventListener('visibilitychange', () => void (document.visibilityState === 'visible' && syncNow()))
}

/** Повертає текст помилки або null */
export async function attempt(fn: () => Promise<void>): Promise<string | null> {
  try {
    await fn()
    return null
  } catch (e) {
    return e instanceof ApiError ? e.message : 'Немає зв’язку із сервером'
  }
}
export const signIn = (email: string, password: string) =>
  attempt(async () => {
    setAccount((await api<{ user: Account }>('POST', '/auth/login', { email, password })).user)
    void syncNow()
  })
export const signUp = (email: string, password: string) =>
  attempt(async () => {
    const { user } = await api<{ user?: Account }>('POST', '/auth/register', { email, password })
    // Сервер без пошти впускає одразу
    if (user) {
      setAccount(user)
      void syncNow()
    }
  }).then((e) => e ?? (account ? null : 'Лист надіслано. Підтвердь email за посиланням, повернись сюди й увійди.'))
let options: Promise<ServerOptions> | null = null
/** Що вміє сервер. Невдалу відповідь не запам'ятовуємо. */
export function serverOptions(): Promise<ServerOptions> {
  options ??= api<ServerOptions>('GET', '/auth/options').catch((e) => { options = null; throw e })
  return options
}
export const forgotPassword = (email: string) =>
  attempt(async () => {
    await api('POST', '/auth/password/forgot', { email })
  }).then((e) => e ?? 'Якщо такий акаунт є, на пошту прийде посилання для нового пароля.')
export const signOut = () =>
  attempt(async () => {
    await api('POST', '/auth/logout', {})
    // Наступна людина на цьому пристрої не має отримувати чужих сповіщень
    localStorage.removeItem('push')
    localStorage.removeItem('show-place')
    void navigator.serviceWorker?.getRegistration().then(async (r) => (await r?.pushManager?.getSubscription())?.unsubscribe()).catch(() => {})
    setAccount(null)
  })
export const signOutOthers = () => attempt(async () => { await api('DELETE', '/auth/sessions') })
export const hasPassword = async () => (await api<{ user: { password: boolean } }>('GET', '/auth/me')).user.password
/** Дані на пристрої лишаються й стають «нічиїми»: їх можна віддати новому акаунту. proof: пароль або, якщо вхід лише через Google, свій email */
export const deleteAccount = (proof: { password: string } | { email: string }) =>
  attempt(async () => {
    await api('POST', '/account/delete', proof)
    await db.transaction('rw', [...SYNC_TABLES.map((t) => db.rows(t)), db.meta], async () => {
      await db.meta.clear()
      for (const t of SYNC_TABLES) await db.rows(t).toCollection().modify({ dirty: 1 })
    })
    setAccount(null)
  })
