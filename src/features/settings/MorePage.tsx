import { saveFile } from '../../ui/file.ts'
import { useLiveQuery } from 'dexie-react-hooks'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Link, useNavigate } from 'react-router'
import { exportData, importData, removeExercise, removeTemplate, saveTemplate, templates } from '../../db/repo.ts'
import { MUSCLES, type TemplateRow } from '../../domain/types.ts'
import { deleteAccount, hasPassword, signOut, signOutOthers, syncNow, useSync } from '../../sync/service.ts'
import { isFallbackRemembered, resetFallback } from '../../voice/recognizer.ts'
import { plural, time } from '../../ui/format.ts'
import { InstallRow } from '../../ui/install.tsx'
import { Empty, Icon, Page, Segmented, Sheet, useToast } from '../../ui/kit.tsx'
import { applyTheme, by, type Theme } from '../../ui/look.ts'
import { SexSwitch } from '../../ui/sex.tsx'
import { setIntro } from '../../ui/tour.tsx'
import { useBros } from '../bros/bros.ts'
import { Avatar, ProfileSheet } from '../bros/profile.tsx'
import { ExerciseForm, ExercisePicker, useExercises } from '../shared.tsx'

declare const __BUILD__: string
const VERSION = new Date(__BUILD__).toLocaleString('uk-UA', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })

export function MorePage() {
  const navigate = useNavigate()
  const [theme, setTheme] = useState<Theme>(document.documentElement.dataset.theme === 'light' ? 'light' : 'dark')
  const [fallback, setFallback] = useState(isFallbackRemembered)
  const nav = 'card flex min-h-14 items-center justify-between font-medium active:brightness-95'
  return (
    <Page title="Ще">
      <Profile />
      <InstallRow className={nav} />
      <Link to="/more/templates" className={nav}>Шаблони тренувань</Link>
      <Link to="/more/exercises" className={nav}>Мої вправи</Link>
      <Account />
      <section className="card space-y-3"><h2 className="h2">Вигляд</h2><SexSwitch /><Segmented label="Тема" value={theme} options={[['dark', 'Темна'], ['light', 'Світла']]} onChange={(t) => { applyTheme(t); setTheme(t) }} /></section>
      <section className="card space-y-2">
        <h2 className="h2">Голосовий ввід</h2>
        <p className="text-muted">Скажи «80 на 10», «три по десять з вагою 60», «ще раз» або «скасуй». Можна почати з назви вправи.</p>
        {fallback && <><p>На цьому пристрої увімкнено диктовку через клавіатуру.</p><button type="button" className="btn w-full" onClick={() => { resetFallback(); setFallback(false) }}>Повернути кнопку мікрофона</button></>}
      </section>
      <Backup />
      <button type="button" className={`${nav} w-full`} onClick={() => { setIntro('show'); void navigate('/') }}>Показати підказки ще раз</button>
      <p className="text-center text-[14px] text-muted">Версія {VERSION}</p>
    </Page>
  )
}

/** Без зв'язку профіль не завантажити, тож і картки немає */
function Profile() {
  const me = useBros().data?.me
  const [open, setOpen] = useState(false)
  if (!me) return null
  return (
    <>
      <button type="button" className="card flex w-full items-center gap-4 text-left active:brightness-95" onClick={() => setOpen(true)}>
        <Avatar name={me.name ?? '?'} id={me.id} avatar={me.avatar} className="size-16 text-[24px]" />
        <span className="min-w-0 flex-1"><span className="block truncate font-semibold">{me.name ?? 'Впиши ім’я'}</span><span className="line-clamp-2 text-[14px] break-words text-muted">{me.bio ?? 'Додай фото й кілька слів про себе'}</span></span>
        <span className="-rotate-90 text-muted"><Icon name="chevron" size={20} /></span>
      </button>
      {open && <ProfileSheet onClose={() => setOpen(false)} />}
    </>
  )
}

function Account() {
  const s = useSync()
  const toast = useToast()
  const [deleting, setDeleting] = useState(false)
  const status = { idle: s.lastSync ? `Синхронізовано о ${time(s.lastSync)}` : 'Очікує синхронізації', syncing: 'Синхронізую…', offline: 'Немає зв’язку. Зміни збережено на пристрої.', error: `Не вдалося синхронізувати: ${s.error}`, conflict: '' }[s.status]
  const tell = (ok: string) => (e: string | null) => toast(e ? { text: e, tone: 'bad' } : { text: ok })
  return (
    <section className="card space-y-3"><h2 className="h2">Акаунт</h2>
      <div><p className="break-all">{s.email}</p><p role="status" className={s.status === 'error' ? 'text-bad' : 'text-muted'}>{status}</p></div>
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

function DeleteSheet({ onClose }: { onClose: () => void }) {
  const [byPassword, setByPassword] = useState<boolean | null>(null)
  const [proof, setProof] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  useEffect(() => { void hasPassword().then(setByPassword, () => setError('Немає зв’язку із сервером')) }, [])
  return (
    <Sheet title="Видалити акаунт?" onClose={onClose}>
      <form className="space-y-3" onSubmit={async (e) => { e.preventDefault(); setBusy(true); setError(await deleteAccount(byPassword ? { password: proof } : { email: proof })); setBusy(false) }}>
        <p className="text-muted">Дані на сервері, {by('братву', 'сестринство')} й фото буде видалено назавжди. Тренування на цьому пристрої залишаться й перейдуть у новий акаунт, якщо створиш його тут.</p>
        {byPassword !== null && (byPassword
          ? <input className="field" type="password" autoComplete="current-password" placeholder="Пароль" aria-label="Пароль для підтвердження" value={proof} onChange={(e) => setProof(e.target.value)} />
          : <input className="field" type="email" autoComplete="off" placeholder="Впиши свій email" aria-label="Email для підтвердження" value={proof} onChange={(e) => setProof(e.target.value)} />)}
        {error && <p role="alert" className="text-bad">{error}</p>}
        <button className="btn btn-bad w-full" disabled={busy || !proof}>Видалити акаунт</button>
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
    await saveFile(f)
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
