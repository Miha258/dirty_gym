import { useEffect, useState } from 'react'
import { api } from '../../sync/api.ts'
import { serverOptions } from '../../sync/service.ts'
import { installed, ios } from '../../ui/install-state.ts'
import { useToast } from '../../ui/kit.tsx'
import { by } from '../../ui/look.ts'

// Дозвіл браузера не зникає, коли людина вимикає сповіщення в додатку, тому вибір пам'ятаємо окремо
const KEY = 'push'
const supported = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window
const wanted = () => localStorage.getItem(KEY) === 'on'

async function subscribe() {
  const { push } = await serverOptions()
  if (!push) throw new Error('Сервер поки не надсилає сповіщень')
  const reg = await navigator.serviceWorker.ready
  let sub = await reg.pushManager.getSubscription()
  const key = sub?.options.applicationServerKey
  const b64 = (b: ArrayBuffer) => btoa(String.fromCharCode(...new Uint8Array(b))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
  // Підписка зі старим ключем сервера не працює
  if (sub && key && b64(key) !== push) { await sub.unsubscribe(); sub = null }
  sub ??= await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: push })
  const { endpoint, keys } = sub.toJSON()
  await api('PUT', '/push', { endpoint, keys })
}
/** Після входу або оновлення браузера підписка могла змінитися */
export async function refreshPush() {
  if (supported() && wanted() && Notification.permission === 'granted') await subscribe().catch(() => {})
}

/** quiet — не показувати, коли вже ввімкнено; why — навіщо вони на цьому екрані: тоді пояснюємо й те, чому ввімкнути не можна */
export function PushCard({ quiet, why }: { quiet?: boolean; why?: string }) {
  const toast = useToast()
  const [available, setAvailable] = useState(false)
  const [permission, setPermission] = useState(() => (supported() ? Notification.permission : 'default'))
  const [on, setOn] = useState(wanted)
  const [busy, setBusy] = useState(false)
  useEffect(() => { void serverOptions().then((o) => setAvailable(!!o.push), () => {}) }, [])
  if (!available) return null
  if (!supported()) return ios && !installed() && !quiet ? <section className="card"><h2 className="h2">Сповіщення</h2><p className="text-muted">На iPhone вони працюють лише у встановленому додатку: «Ще» → «Встановити додаток».</p></section> : null
  if (permission === 'denied') return quiet ? null : <section className="card"><h2 className="h2">Сповіщення вимкнено</h2><p className="text-muted">Ти {by('заборонив', 'заборонила')} їх у браузері. Дозволь для {location.host} у налаштуваннях телефона, тоді повернись сюди.</p></section>
  const enable = async () => {
    setBusy(true)
    try {
      const p = await Notification.requestPermission()
      setPermission(p)
      if (p !== 'granted') return
      await subscribe()
      localStorage.setItem(KEY, 'on')
      setOn(true)
      toast({ text: 'Сповіщення ввімкнено' })
    } catch (e) {
      toast({ text: e instanceof Error && e.message ? `Не вдалося ввімкнути: ${e.message}` : 'Не вдалося ввімкнути сповіщення', tone: 'bad' })
    } finally { setBusy(false) }
  }
  const disable = async () => {
    localStorage.removeItem(KEY)
    setOn(false)
    await Promise.allSettled([api('DELETE', '/push'), navigator.serviceWorker.ready.then(async (r) => (await r.pushManager.getSubscription())?.unsubscribe())])
  }
  if (on && permission === 'granted') return quiet || why ? null : <button type="button" className="min-h-11 text-[14px] text-muted underline underline-offset-4" onClick={() => void disable()}>Вимкнути сповіщення</button>
  return (
    <section className="card space-y-3"><div><h2 className="h2">Увімкни сповіщення</h2><p className="text-muted">{why ?? `Дізнаєшся, коли ${by('братва пішла', 'сестри пішли')} в зал або хтось хоче тебе додати.`}</p></div>
      <button type="button" className="btn w-full" disabled={busy} onClick={() => void enable()}>Увімкнути</button></section>
  )
}
