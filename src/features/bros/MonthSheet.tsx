import { useLiveQuery } from 'dexie-react-hooks'
import { useRef, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router'
import { activeWorkout, bodyWeights, countedWorkouts, sessionsByExercise } from '../../db/repo.ts'
import { monthProgress, monthToShare } from '../../domain/month.ts'
import { dateKey } from '../../domain/stats.ts'
import { syncNow } from '../../sync/service.ts'
import { saveFile } from '../../ui/file.ts'
import { Sheet, useToast } from '../../ui/kit.tsx'
import { by } from '../../ui/look.ts'
import { useExercises } from '../shared.tsx'
import { type Lift, postMonth, useBros } from './bros.ts'
import { cardFile, MonthCard } from './card.tsx'

const ASKED = 'month-asked'
const localMonth = (iso: string) => dateKey(new Date(iso)).slice(0, 7)

/** Наприкінці місяця сам пропонує поділитися: раз на місяць, не посеред тренування. Зі сповіщення (/feed?month=1) відкривається завжди. */
export function MonthAlert() {
  const { data } = useBros()
  const [params, setParams] = useSearchParams()
  const [asked, setAsked] = useState(() => localStorage.getItem(ASKED))
  const mine = useLiveQuery(async () => ({ busy: !!(await activeWorkout()), months: new Set((await countedWorkouts()).map((w) => localMonth(w.started_at))) }))
  const forced = params.has('month')
  const month = monthToShare(new Date())
  if (!data || !mine) return null
  const key = `${month}:${data.me.code}`
  const posted = data.me.posted_at !== null && Date.now() - new Date(data.me.posted_at).getTime() < 7 * 86_400_000
  const due = month !== null && asked !== key && !posted && data.bros.length > 0 && !data.incoming.length && !!data.me.name && !mine.busy && mine.months.has(month)
  if (!forced && !due) return null
  return <MonthSheet ask={month ?? undefined} onClose={() => {
    if (month) { localStorage.setItem(ASKED, key); setAsked(key) }
    if (forced) setParams({}, { replace: true })
  }} />
}

const STATS = [['workouts', 'Тренування'], ['tonnage', 'Тоннаж'], ['sets', 'Підходи'], ['weight', 'Вага тіла']] as const
const chip = 'chip !bg-raised aria-pressed:!bg-ink'

/** Картинка з найкращими підходами й загальною статистикою. Людина сама обирає, що на ній буде; братва побачить таку саму. */
export function MonthSheet({ ask, onClose }: { ask?: string; onClose: () => void }) {
  const navigate = useNavigate()
  const { get, ready } = useExercises()
  const toast = useToast()
  const me = useBros().data?.me
  const canvas = useRef<HTMLCanvasElement>(null)
  const [at] = useState(() => new Date())
  /** Показники, які людина перемкнула. Типово немає ваги тіла й шостої вправи. */
  const [flipped, setFlipped] = useState<string[]>([])
  const [busy, setBusy] = useState(false)
  const m = useLiveQuery(async () => {
    if (!ready) return null
    const [sessions, weights, ws] = await Promise.all([sessionsByExercise(), bodyWeights(), countedWorkouts()])
    return monthProgress(sessions, (id) => get(id).loadType, weights, ws.map((w) => w.started_at), at)
  }, [ready, get])
  if (!m) return null
  if (!m.weight && !m.lifts.length && !m.workouts) return <Sheet title="Мій місяць" onClose={onClose}><p className="text-muted">Поки нема чого показати. Запиши хоча б один підхід.</p><button type="button" className="btn mt-4 w-full" onClick={onClose}>Зрозуміло</button></Sheet>
  const on = (k: string) => (k !== 'weight' && k !== m.lifts[5]?.id) !== flipped.includes(k)
  const toggle = (k: string) => setFlipped(flipped.includes(k) ? flipped.filter((x) => x !== k) : [...flipped, k])
  const stats = STATS.filter(([k]) => (k === 'weight' ? m.weight : m[k] > 0))
  const pick = (k: 'workouts' | 'tonnage' | 'sets') => (m[k] > 0 && on(k) ? m[k] : null)
  const weight = m.weight && on('weight') ? m.weight : null
  const post = {
    workouts: pick('workouts'), tonnage: pick('tonnage'), sets: pick('sets'), weight_from: weight?.from ?? null, weight_to: weight?.to ?? null,
    lifts: m.lifts.filter((l) => on(l.id)).map(({ id, ...l }): Lift => ({ name: get(id).name, ...l })),
  }
  const empty = !post.lifts.length && !weight && post.workouts === null && post.tonnage === null && post.sets === null
  const toggles = (list: (readonly [string, string])[]) => (
    <div className="no-scrollbar -mx-5 flex gap-2 overflow-x-auto px-5">{list.map(([k, label]) => <button key={k} type="button" className={chip} aria-pressed={on(k)} onClick={() => toggle(k)}>{label}</button>)}</div>
  )
  return (
    <Sheet title={ask ? by('Покажи братві свій місяць', 'Покажи сестрам свій місяць') : 'Мій місяць'} onClose={onClose}>
      <MonthCard card={{ ...post, name: me?.name ?? 'Мій місяць', at: at.toISOString() }} canvasRef={canvas} className="mx-auto max-h-[44dvh] max-w-full" />
      <div role="group" aria-label="Що показати" className="mt-3 space-y-2">
        <p className="text-[14px] text-muted">Обери, що показати:</p>
        {toggles([...stats])}
        {m.lifts.length > 0 && toggles(m.lifts.map((l) => [l.id, get(l.id).name]))}
      </div>
      <div className="mt-4 space-y-2">
        <button type="button" className="btn btn-main w-full" disabled={busy || empty} onClick={async () => {
          setBusy(true)
          const e = await postMonth(post)
          setBusy(false)
          if (e) return toast({ text: e, tone: 'bad' })
          void syncNow()
          toast(by({ text: 'Братва бачить твій місяць', action: { label: 'Глянути', run: () => void navigate('/feed') } }, { text: 'Сестри бачать твій місяць' }))
          onClose()
        }}>{by('Показати братві', 'Показати сестрам')}</button>
        <button type="button" className="btn w-full" disabled={empty} onClick={async () => { try { await saveFile(await cardFile(canvas.current!)) } catch { toast({ text: 'Не вдалося зберегти картинку', tone: 'bad' }) } }}>Надіслати картинку</button>
        {ask && <button type="button" className="min-h-11 w-full text-muted" onClick={onClose}>Не зараз</button>}
      </div>
    </Sheet>
  )
}
