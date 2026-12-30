import { useLiveQuery } from 'dexie-react-hooks'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Link } from 'react-router'
import { db, SYNC_TABLES } from '../../db/db.ts'
import { exportData, importData, removeExercise, removeTemplate, saveTemplate, templates, wipeLocal } from '../../db/repo.ts'
import { MUSCLES, type TemplateRow } from '../../domain/types.ts'
import { deleteAccount, forgotPassword, mailEnabled, signIn, signOut, signOutOthers, signUp, syncNow, useSync } from '../../sync/service.ts'
import { isFallbackRemembered, resetFallback } from '../../voice/recognizer.ts'
import { plural, time } from '../../ui/format.ts'
import { InstallRow } from '../../ui/install.tsx'
import { Empty, Icon, Page, Segmented, Sheet, useToast } from '../../ui/kit.tsx'
import { ExerciseForm, ExercisePicker, useExercises } from '../shared.tsx'

type Theme = 'dark' | 'light'
export function applyTheme(t: Theme) {
  localStorage.setItem('theme', t)
  document.documentElement.dataset.theme = t
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', t === 'dark' ? '#071229' : '#edf3ff')
}

export function MorePage() {
  const [theme, setTheme] = useState<Theme>(document.documentElement.dataset.theme === 'light' ? 'light' : 'dark')
  const [fallback, setFallback] = useState(isFallbackRemembered)
  const nav = 'card flex min-h-14 items-center justify-between font-medium active:brightness-95'
  return (
    <Page title="Ще">
      <InstallRow className={nav} />
      <Link to="/more/templates" className={nav}>Шаблони тренувань</Link>
      <Link to="/more/exercises" className={nav}>Мої вправи</Link>
      <Link to="/more/dumbbells" className={nav}>Грязь</Link>
      <Account />
      <section className="card space-y-3"><h2 className="h2">Вигляд</h2><Segmented label="Тема" value={theme} options={[['dark', 'Темна'], ['light', 'Світла']]} onChange={(t) => { applyTheme(t); setTheme(t) }} /></section>
      <section className="card space-y-2">
        <h2 className="h2">Голосовий ввід</h2>
        <p className="text-muted">Скажи «80 на 10», «три по десять з вагою 60», «ще раз» або «скасуй». Можна почати з назви вправи.</p>
        {fallback && <><p>На цьому пристрої увімкнено диктовку через клавіатуру.</p><button type="button" className="btn w-full" onClick={() => { resetFallback(); setFallback(false) }}>Повернути кнопку мікрофона</button></>}
      </section>
      <Backup />
    </Page>
  )
}

function Account() {
  const s = useSync()
  const toast = useToast()
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [message, setMessage] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const [mailOn, setMailOn] = useState<boolean | null>(null)
  const form = s.server === 'ready' && !s.email
  useEffect(() => { if (form) void mailEnabled().then(setMailOn) }, [form])
  if (s.server === 'none') return <section className="card"><h2 className="h2">Синхронізація</h2><p className="text-muted">Сервер не підключено. Дані зберігаються лише на цьому пристрої, тому час від часу роби резервну копію.</p></section>
  if (s.email) {
    const status = { idle: s.lastSync ? `Синхронізовано о ${time(s.lastSync)}` : 'Очікує синхронізації', syncing: 'Синхронізую…', offline: 'Немає зв’язку. Зміни збережено на пристрої.', error: `Не вдалося синхронізувати: ${s.error}`, conflict: 'На пристрої дані іншого акаунта. Синхронізацію зупинено, щоб їх не змішати.' }[s.status]
    const tell = (ok: string) => (e: string | null) => toast(e ? { text: e, tone: 'bad' } : { text: ok })
    return (
      <section className="card space-y-3"><h2 className="h2">Синхронізація</h2>
        <div><p className="break-all">{s.email}</p><p role="status" className={s.status === 'error' || s.status === 'conflict' ? 'text-bad' : 'text-muted'}>{status}</p></div>
        {s.status === 'conflict' && <button type="button" className="btn btn-bad w-full" onClick={async () => {
          const unsent = (await Promise.all(SYNC_TABLES.map((t) => db.rows(t).where('dirty').equals(1).count()))).reduce((a, b) => a + b, 0) + (await db.dumbbells.count())
          if (confirm(`Видалити дані попереднього акаунта з цього пристрою?${unsent ? ` Серед них ${unsent} змін, яких ще немає в хмарі: спершу зроби резервну копію.` : ''}`)) { await wipeLocal(); void syncNow() }
        }}>Очистити пристрій і завантажити мій акаунт</button>}
        <div className="flex gap-2"><button type="button" className="btn flex-1" disabled={s.status === 'syncing'} onClick={() => void syncNow()}>Синхронізувати</button><button type="button" className="btn flex-1" onClick={() => void signOut().then((e) => e && toast({ text: e, tone: 'bad' }))}>Вийти</button></div>
        <details><summary className="flex min-h-11 cursor-pointer items-center text-muted underline underline-offset-4">Керувати акаунтом</summary>
          <div className="space-y-2 pt-1">
            <button type="button" className="btn w-full" onClick={() => void signOutOthers().then(tell('На інших пристроях виконано вихід'))}>Вийти на інших пристроях</button>
            <button type="button" className="btn btn-bad w-full" onClick={() => setDeleting(true)}>Видалити акаунт</button>
          </div></details>
        {deleting && <DeleteSheet onClose={() => setDeleting(false)} />}
      </section>
    )
  }
  const run = async (fn: () => Promise<string | null>) => { setBusy(true); setMessage(null); try { setMessage(await fn()) } finally { setBusy(false) } }
  const mail = email.trim()
  return (
    <section className="card"><h2 className="h2">Синхронізація</h2><p className="mb-3 text-muted">{s.expired ? 'Сесія завершилась. Увійди знову: дані на пристрої збережено.' : 'Увійди, щоб мати ті самі дані на телефоні й комп’ютері.'}</p>
      <form className="space-y-2" onSubmit={(e) => { e.preventDefault(); void run(() => signIn(mail, password)) }}>
        <input className="field" type="email" autoComplete="email" placeholder="Email" aria-label="Email" value={email} onChange={(e) => setEmail(e.target.value)} />
        <input className="field" type="password" autoComplete="current-password" placeholder="Пароль, від 8 символів" aria-label="Пароль" value={password} onChange={(e) => setPassword(e.target.value)} />
        {message && <p role="alert" className="text-warn">{message}</p>}
        <div className="flex gap-2"><button className="btn btn-main flex-1" disabled={busy || !mail || !password}>Увійти</button><button type="button" className="btn flex-1" disabled={busy || !mail || password.length < 8} onClick={() => void run(() => signUp(mail, password))}>Створити акаунт</button></div>
        {mailOn === true && <button type="button" className="min-h-11 text-muted underline underline-offset-4 disabled:opacity-45" disabled={busy || !mail} onClick={() => void run(() => forgotPassword(mail))}>Забув пароль</button>}
        {mailOn === false && <p className="text-[14px] text-muted">Збережи пароль: відновити його самостійно поки не можна.</p>}
      </form>
    </section>
  )
}

function DeleteSheet({ onClose }: { onClose: () => void }) {
  const [password, setPassword] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  return (
    <Sheet title="Видалити акаунт?" onClose={onClose}>
      <form className="space-y-3" onSubmit={async (e) => { e.preventDefault(); setBusy(true); setError(await deleteAccount(password)); setBusy(false) }}>
        <p className="text-muted">Дані на сервері буде видалено назавжди. Тренування на цьому пристрої залишаться.</p>
        <input data-autofocus className="field" type="password" autoComplete="current-password" placeholder="Пароль" aria-label="Пароль для підтвердження" value={password} onChange={(e) => setPassword(e.target.value)} />
        {error && <p role="alert" className="text-bad">{error}</p>}
        <button className="btn btn-bad w-full" disabled={busy || !password}>Видалити акаунт</button>
      </form>
    </Sheet>
  )
}

function Backup() {
  const toast = useToast()
  const file = useRef<HTMLInputElement>(null)
  const save = async () => {
    const name = `trenuvannia-${new Date().toISOString().slice(0, 10)}.json`
    const f = new File([await exportData()], name, { type: 'application/json' })
    // У встановленому PWA на iPhone завантаження файлу ненадійне, а «Поділитися» працює
    if (matchMedia('(pointer: coarse)').matches && navigator.canShare?.({ files: [f] })) {
      await navigator.share({ files: [f] }).catch(() => {})
      return
    }
    const a = document.createElement('a')
    a.href = URL.createObjectURL(f)
    a.download = name
    a.click()
    setTimeout(() => URL.revokeObjectURL(a.href), 1000)
  }
  return (
    <section className="card space-y-3"><h2 className="h2">Резервна копія</h2>
      <p className="text-muted">Відновлення доповнює поточні дані: якщо запис є в обох місцях, лишається новіший.</p>
      <div className="flex gap-2"><button type="button" className="btn flex-1" onClick={() => void save()}>Зберегти копію</button><button type="button" className="btn flex-1" onClick={() => file.current!.click()}>Відновити</button></div>
      <input ref={file} type="file" accept="application/json,.json" hidden aria-label="Файл резервної копії" onChange={async (e) => {
        const f = e.target.files?.[0]
        e.target.value = ''
        if (!f) return
        try { toast({ text: `Відновлено: ${plural(await importData(await f.text()), 'запис', 'записи', 'записів')}` }) } catch (err) { toast({ text: err instanceof Error ? err.message : 'Не вдалося прочитати файл', tone: 'bad' }) }
      }} />
    </section>
  )
}

const back = <Link to="/more" className="grid size-12 place-items-center text-muted" aria-label="Назад"><Icon name="close" /></Link>

export function TemplatesPage() {
  const { get } = useExercises()
  const list = useLiveQuery(templates)
  const [edit, setEdit] = useState<Pick<TemplateRow, 'name' | 'exercise_ids'> & { id?: string } | null>(null)
  if (!list) return null
  return (
    <Page title="Шаблони" action={back}>
      {!list.length && <Empty title="Шаблонів ще немає">Збери вправи одного тренувального дня, щоб починати одним дотиком.</Empty>}
      {list.map((t) => <button key={t.id} type="button" className="card block w-full text-left" onClick={() => setEdit(t)}><span className="block font-semibold">{t.name}</span><span className="text-[14px] text-muted">{t.exercise_ids.map((id) => get(id).name).join(', ') || 'Без вправ'}</span></button>)}
      <button type="button" className="btn btn-main w-full" onClick={() => setEdit({ name: '', exercise_ids: [] })}><Icon name="plus" />Створити шаблон</button>
      {edit && <TemplateSheet template={edit} onClose={() => setEdit(null)} />}
    </Page>
  )
}

function TemplateSheet({ template, onClose }: { template: Pick<TemplateRow, 'name' | 'exercise_ids'> & { id?: string }; onClose: () => void }) {
  const { get } = useExercises()
  const [name, setName] = useState(template.name)
  const [ids, setIds] = useState(template.exercise_ids)
  const [picking, setPicking] = useState(false)
  const up = (i: number) => setIds(ids.with(i - 1, ids[i]).with(i, ids[i - 1]))
  if (picking) return <ExercisePicker onClose={() => setPicking(false)} onPick={(id) => { if (!ids.includes(id)) setIds([...ids, id]); setPicking(false) }} />
  const icon = (label: string, child: ReactNode, onClick: () => void, disabled = false) => <button type="button" className="grid size-11 place-items-center text-muted disabled:opacity-30" aria-label={label} disabled={disabled} onClick={onClick}>{child}</button>
  return (
    <Sheet title={template.id ? 'Змінити шаблон' : 'Новий шаблон'} onClose={onClose}>
      <div className="space-y-3">
        <input className="field" placeholder="Назва, наприклад «Груди й трицепс»" aria-label="Назва шаблону" maxLength={60} value={name} onChange={(e) => setName(e.target.value)} />
        <ol>{ids.map((id, i) => <li key={id} className="flex min-h-13 items-center border-b border-line"><span className="flex-1">{get(id).name}</span>{icon(`Підняти ${get(id).name}`, <Icon name="up" size={20} />, () => up(i), i === 0)}{icon(`Прибрати ${get(id).name}`, <Icon name="close" size={20} />, () => setIds(ids.filter((x) => x !== id)))}</li>)}</ol>
        <button type="button" className="btn w-full" onClick={() => setPicking(true)}><Icon name="plus" />Додати вправу</button>
        <button type="button" className="btn btn-main w-full" disabled={!name.trim() || !ids.length} onClick={async () => { await saveTemplate({ id: template.id, name, exercise_ids: ids }); onClose() }}>Зберегти шаблон</button>
        {template.id && <button type="button" className="btn btn-bad w-full" onClick={async () => { if (confirm(`Видалити шаблон «${template.name}»?`)) { await removeTemplate(template.id!); onClose() } }}>Видалити шаблон</button>}
      </div>
    </Sheet>
  )
}

export function ExercisesPage() {
  const { list } = useExercises()
  const [creating, setCreating] = useState(false)
  const mine = list.filter((e) => e.custom)
  return (
    <Page title="Мої вправи" action={back}>
      {!mine.length && <Empty title="Власних вправ немає">У каталозі вже є {plural(list.length, 'вправа', 'вправи', 'вправ')}. Додай те, чого бракує.</Empty>}
      {mine.map((e) => <div key={e.id} className="card flex items-center gap-2 !py-2"><span className="flex-1"><span className="block font-medium">{e.name}</span><span className="text-[14px] text-muted">{MUSCLES[e.muscle]}</span></span>
        <button type="button" className="grid size-11 place-items-center text-muted" aria-label={`Видалити ${e.name}`} onClick={() => confirm(`Видалити вправу «${e.name}»? Історія підходів залишиться.`) && void removeExercise(e.id)}><Icon name="close" size={20} /></button></div>)}
      <button type="button" className="btn btn-main w-full" onClick={() => setCreating(true)}><Icon name="plus" />Створити вправу</button>
      {creating && <Sheet title="Нова вправа" onClose={() => setCreating(false)}><ExerciseForm onSaved={() => setCreating(false)} /></Sheet>}
    </Page>
  )
}
