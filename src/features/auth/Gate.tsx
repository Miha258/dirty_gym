import { useEffect, useState, type ReactNode } from 'react'
import { wipeLocal } from '../../db/repo.ts'
import { db, SYNC_TABLES } from '../../db/db.ts'
import { by, LOGO } from '../../ui/look.ts'
import { SexSwitch } from '../../ui/sex.tsx'
import { forgotPassword, serverOptions, type ServerOptions, signIn, signOut, signUp, syncNow, useSync } from '../../sync/service.ts'

const Screen = ({ children }: { children?: ReactNode }) => (
  <main className="pt-safe mx-auto grid min-h-dvh max-w-sm content-center gap-6 px-5 pb-10">
    <div className="text-center"><img src={LOGO} alt="" className="mx-auto size-20" /><h1 className="h1 mx-auto mt-3">Dirty Gym</h1></div>
    {children}
  </main>
)

/** Помилка входу через Google повертається в частині після # */
const googleError = () => {
  const m = /^#login-error=(.+)$/.exec(location.hash)
  if (!m) return null
  history.replaceState(history.state, '', location.pathname)
  try { return decodeURIComponent(m[1]) } catch { return null }
}

/** Без акаунта нічого не видно й нічого не створити. Без мережі пускаємо того, хто вже входив на цьому пристрої. */
export function Gate({ children }: { children: ReactNode }) {
  const s = useSync()
  if (s.conflict) return <Conflict />
  if (s.email) return children
  if (s.server === 'unknown' && s.status === 'idle') return <Screen />
  return <Login />
}

function Login() {
  const s = useSync()
  const [options, setOptions] = useState<ServerOptions | null>(null)
  const [mode, setMode] = useState<'in' | 'up'>('in')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [message, setMessage] = useState(googleError)
  const [busy, setBusy] = useState(false)
  useEffect(() => { if (s.server === 'ready') void serverOptions().then(setOptions, () => {}) }, [s.server])
  if (s.server !== 'ready') return (
    <Screen><div className="card space-y-3 text-center"><p>{s.server === 'none' ? 'Сервер не підключено.' : 'Немає зв’язку із сервером. Щоб увійти вперше, потрібен інтернет.'}</p><button type="button" className="btn w-full" onClick={() => location.reload()}>Спробувати ще</button></div></Screen>
  )
  const mail = email.trim()
  const run = async (fn: () => Promise<string | null>) => { setBusy(true); setMessage(null); try { setMessage(await fn()) } finally { setBusy(false) } }
  const up = mode === 'up'
  return (
    <Screen>
      <div className="space-y-4">
        <SexSwitch />
        {s.expired && <p className="text-center text-warn">Сесія завершилась. Увійди знову: дані на пристрої збережено.</p>}
        {options?.google && <>
          <a href="/api/auth/google" className="btn w-full !bg-white !text-[#1f1f1f]"><GoogleLogo />Увійти через Google</a>
          <div className="flex items-center gap-3 text-[14px] text-muted before:h-px before:flex-1 before:bg-line after:h-px after:flex-1 after:bg-line">або</div>
        </>}
        <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); void run(() => (up ? signUp(mail, password) : signIn(mail, password))) }}>
          <input className="field" type="email" autoComplete="email" placeholder="Email" aria-label="Email" value={email} onChange={(e) => setEmail(e.target.value)} />
          <input className="field" type="password" autoComplete={up ? 'new-password' : 'current-password'} placeholder={up ? 'Пароль, від 8 символів' : 'Пароль'} aria-label="Пароль" value={password} onChange={(e) => setPassword(e.target.value)} />
          {message && <p role="alert" className="text-warn">{message}</p>}
          <button className="btn btn-main w-full" disabled={busy || !mail || (up ? password.length < 8 : !password)}>{up ? 'Створити акаунт' : 'Увійти'}</button>
        </form>
        {up && options?.mail === false && <p className="text-[14px] text-muted">Збережи пароль: відновити його самостійно поки не можна.</p>}
        <div className="flex flex-wrap justify-center gap-x-6 text-muted">
          <button type="button" className="min-h-11 underline underline-offset-4" onClick={() => { setMode(up ? 'in' : 'up'); setMessage(null) }}>{up ? 'У мене вже є акаунт' : 'Створити акаунт'}</button>
          {!up && options?.mail && <button type="button" className="min-h-11 underline underline-offset-4 disabled:opacity-45" disabled={busy || !mail} onClick={() => void run(() => forgotPassword(mail))}>{by('Забув пароль', 'Забула пароль')}</button>}
        </div>
      </div>
    </Screen>
  )
}

function Conflict() {
  const [busy, setBusy] = useState(false)
  return (
    <Screen><div className="card space-y-3"><h2 className="h2">На пристрої дані іншого акаунта</h2><p className="text-muted">Щоб їх не змішати, спершу очисти пристрій або вийди й увійди в попередній акаунт.</p>
      <button type="button" className="btn btn-bad w-full" disabled={busy} onClick={async () => {
        const unsent = (await Promise.all(SYNC_TABLES.map((t) => db.rows(t).where('dirty').equals(1).count()))).reduce((a, b) => a + b, 0) + (await db.dumbbells.count())
        if (!confirm(`Видалити дані попереднього акаунта з цього пристрою?${unsent ? ` Серед них ${unsent} змін, яких ще немає в хмарі.` : ''}`)) return
        setBusy(true)
        await wipeLocal()
        // Згоду показувати своє місце ця людина має дати сама
        localStorage.removeItem('show-place')
        await syncNow()
        setBusy(false)
      }}>Очистити пристрій і продовжити</button>
      <button type="button" className="btn w-full" disabled={busy} onClick={() => void signOut()}>Вийти</button></div></Screen>
  )
}

const GoogleLogo = () => (
  <svg width="20" height="20" viewBox="0 0 48 48" aria-hidden="true"><path fill="#EA4335" d="M24 9.500c3.540 0 6.710 1.220 9.210 3.600l6.850-6.850C35.900 2.380 30.470 0 24 0 14.620 0 6.510 5.380 2.560 13.220l7.980 6.190C12.430 13.720 17.740 9.500 24 9.500z" /><path fill="#4285F4" d="M46.980 24.550c0-1.570-.15-3.090-.38-4.550H24v9.020h12.940c-.58 2.960-2.260 5.480-4.780 7.180l7.730 6c4.510-4.180 7.090-10.360 7.090-17.650z" /><path fill="#FBBC05" d="M10.530 28.590c-.48-1.450-.76-2.990-.76-4.590s.27-3.140.76-4.590l-7.980-6.190C.92 16.460 0 20.120 0 24c0 3.880.92 7.540 2.560 10.780l7.970-6.190z" /><path fill="#34A853" d="M24 48c6.480 0 11.930-2.130 15.890-5.810l-7.730-6c-2.150 1.450-4.920 2.300-8.160 2.300-6.260 0-11.570-4.220-13.470-9.910l-7.980 6.190C6.510 42.620 14.620 48 24 48z" /></svg>
)
