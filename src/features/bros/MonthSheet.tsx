import { useLiveQuery } from 'dexie-react-hooks'
import { useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router'
import { activeWorkout, bodyWeights, sessionsByExercise, workouts } from '../../db/repo.ts'
import { monthProgress, monthToShare } from '../../domain/month.ts'
import { dateKey } from '../../domain/stats.ts'
import { syncNow } from '../../sync/service.ts'
import { num, plural } from '../../ui/format.ts'
import { Sheet, useToast } from '../../ui/kit.tsx'
import { useExercises } from '../shared.tsx'
import { type Lift, postMonth, useBros } from './bros.ts'
import { monthName, signed } from './PersonSheet.tsx'

const ASKED = 'month-asked'
const localMonth = (iso: string) => dateKey(new Date(iso)).slice(0, 7)

/** Наприкінці місяця сам пропонує поділитися: раз на місяць, не посеред тренування. Зі сповіщення (/feed?month=1) відкривається завжди. */
export function MonthAlert() {
  const { data } = useBros()
  const [params, setParams] = useSearchParams()
  const [asked, setAsked] = useState(() => localStorage.getItem(ASKED))
  const mine = useLiveQuery(async () => ({ busy: !!(await activeWorkout()), months: new Set((await workouts()).filter((w) => w.finished_at).map((w) => localMonth(w.started_at))) }))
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

/** Людина бачить рівно те, що піде братві, і може прибрати будь-який рядок. */
export function MonthSheet({ ask, onClose }: { ask?: string; onClose: () => void }) {
  const navigate = useNavigate()
  const { get, ready } = useExercises()
  const toast = useToast()
  const [off, setOff] = useState<string[]>([])
  const [busy, setBusy] = useState(false)
  const m = useLiveQuery(async () => {
    if (!ready) return null
    const [sessions, weights, ws] = await Promise.all([sessionsByExercise(), bodyWeights(), workouts()])
    return monthProgress(sessions, (id) => get(id).loadType, weights, ws.filter((w) => w.finished_at).map((w) => w.started_at), new Date())
  }, [ready, get])
  if (!m) return null
  const weight = off.includes('weight') ? null : m.weight
  const lifts: Lift[] = m.lifts.filter((l) => !off.includes(l.id)).map((l) => ({ name: get(l.id).name, from: l.from, to: l.to }))
  const empty = !weight && !lifts.length && !m.workouts
  const toggle = (k: string) => setOff(off.includes(k) ? off.filter((x) => x !== k) : [...off, k])
  const row = (k: string, name: string, from: number, to: number, unit: string) => (
    <li key={k} className="border-t border-line first:border-0"><label className="flex min-h-13 items-center gap-3"><input type="checkbox" className="size-5 flex-none accent-[var(--accent)]" checked={!off.includes(k)} onChange={() => toggle(k)} />
      <span className="min-w-0 flex-1 py-1">{name}<span className="block text-[14px] text-muted">{unit}{num(from, 1)} → {num(to, 1)} кг</span></span><span className="font-bold tabular-nums">{signed(to - from)}</span></label></li>)
  const text = ['Мій прогрес за місяць у Dirty Gym', ...(weight ? [`Вага тіла: ${signed(weight.to - weight.from)}`] : []), ...lifts.map((l) => `${l.name}: ${num(l.from, 1)} → ${num(l.to, 1)} кг`), plural(m.workouts, 'тренування', 'тренування', 'тренувань')].join('\n')
  if (!m.weight && !m.lifts.length && !m.workouts) return <Sheet title="Мій прогрес за місяць" onClose={onClose}><p className="text-muted">Поки нема з чим порівняти. Заверши хоча б одне тренування або запиши вагу тіла двічі за останній місяць.</p><button type="button" className="btn mt-4 w-full" onClick={onClose}>Зрозуміло</button></Sheet>
  return (
    <Sheet title={ask ? 'Покажи братві свій місяць' : 'Мій прогрес за місяць'} onClose={onClose}>
      <p className="text-muted">{ask ? `Підсумок: ${monthName(ask)} ` : ''}Братва побачить лише відмічене.</p>
      <ul className="mt-2">{m.weight && row('weight', 'Вага тіла', m.weight.from, m.weight.to, '')}{m.lifts.map((l) => row(l.id, get(l.id).name, l.from, l.to, '1ПМ '))}</ul>
      <p className="mt-2 text-[14px] text-muted">{plural(m.workouts, 'тренування', 'тренування', 'тренувань')} за 30 днів</p>
      <div className="mt-4 space-y-2">
        <button type="button" className="btn btn-main w-full" disabled={busy || empty} onClick={async () => {
          setBusy(true)
          const e = await postMonth({ weight_from: weight?.from ?? null, weight_to: weight?.to ?? null, workouts: m.workouts, lifts })
          setBusy(false)
          if (e) return toast({ text: e, tone: 'bad' })
          void syncNow()
          toast({ text: 'Братва бачить твій прогрес', action: { label: 'Стрічка', run: () => void navigate('/feed') } })
          onClose()
        }}>Показати братві</button>
        {'share' in navigator && <button type="button" className="btn w-full" disabled={empty} onClick={() => void navigator.share({ text }).catch(() => {})}>Надіслати деінде</button>}
        {ask && <button type="button" className="min-h-11 w-full text-muted" onClick={onClose}>Не зараз</button>}
      </div>
    </Sheet>
  )
}
