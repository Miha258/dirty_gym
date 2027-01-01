import { useLiveQuery } from 'dexie-react-hooks'
import { useMemo, useState } from 'react'
import { Link } from 'react-router'
import { db } from '../../db/db.ts'
import { countedWorkouts, sessionsByExercise } from '../../db/repo.ts'
import { planFor } from '../../domain/catalog.ts'
import { recommend } from '../../domain/progression.ts'
import { records, sessionStats, weekStart, type RecordEvent, type SessionStats } from '../../domain/stats.ts'
import { MUSCLES, type Exercise, type Muscle } from '../../domain/types.ts'
import { day, kg, loadLabel, num } from '../../ui/format.ts'
import { Empty, Icon, Page, Segmented } from '../../ui/kit.tsx'
import { rangeStart, RANGES, TrendChart, type Range } from '../../ui/TrendChart.tsx'
import { ProgressTabs, useExercises } from '../shared.tsx'

type Metric = 'e1rm' | 'working' | 'tonnage' | 'maxReps' | 'relative'
const metricName = (m: Metric, e: Exercise) =>
  ({ e1rm: 'Макс. вага', working: e.loadType === 'bodyweight' ? 'Додаткова вага' : e.loadType === 'assisted' ? 'Підтримка' : 'Робоча вага', tonnage: 'Тоннаж', maxReps: 'Найбільше повторень', relative: 'Макс. вага / вага тіла' })[m]
const RECORD = { weight: 'найбільша вага в підході', e1rm: 'макс. вага', reps: 'повторення' } as const
export const recordLabel = (r: RecordEvent) => `${RECORD[r.kind]} ${r.kind === 'reps' ? num(r.value) : kg(Math.round(r.value * 10) / 10)}`

export function ProgressPage() {
  const { get, ready } = useExercises()
  const data = useLiveQuery(async () => {
    const [sessions, ws, settings, weights] = await Promise.all([sessionsByExercise(), countedWorkouts(), db.exercise_settings.toArray(), db.body_weights.toArray()])
    return { sessions, ws, settings: new Map(settings.map((s) => [s.id, s])), weights: weights.filter((w) => !w.deleted_at).sort((a, b) => a.id.localeCompare(b.id)) }
  })
  const [range, setRange] = useState<Range>('3')
  const [picked, setPicked] = useState<string | null>(null)
  const [metric, setMetric] = useState<Metric>('e1rm')

  const view = useMemo(() => {
    if (!data || !ready) return null
    const stats = new Map<string, SessionStats[]>([...data.sessions].map(([id, s]) => [id, s.map((x) => sessionStats(x, get(id).loadType))]))
    const week = weekStart(new Date())
    const prevWeek = new Date(week.getFullYear(), week.getMonth(), week.getDate() - 7)
    const tonnage = (from: Date, to?: Date) => [...stats.values()].flat().filter((s) => new Date(s.date) >= from && (!to || new Date(s.date) < to)).reduce((a, s) => a + s.tonnage, 0)
    const month = new Date(Date.now() - 30 * 86_400_000)
    const recs = [...stats].flatMap(([id, s]) => {
      // Одна вправа за одне тренування — один рядок, найважливіший рекорд першим
      const seen = new Set<string>()
      return records(s).filter((r) => new Date(r.date) >= month && !seen.has(r.workoutId) && seen.add(r.workoutId)).map((r) => ({ id, r }))
    }).sort((a, b) => b.r.date.localeCompare(a.r.date)).slice(0, 5)
    const advice = [...data.sessions].map(([id, s]) => ({ id, rec: recommend(s, planFor(get(id), data.settings.get(id)), get(id).loadType, new Date()) }))
    return {
      stats, recs,
      count: data.ws.filter((w) => new Date(w.started_at) >= week).length,
      prevCount: data.ws.filter((w) => new Date(w.started_at) >= prevWeek && new Date(w.started_at) < week).length,
      tonnage: tonnage(week), prevTonnage: tonnage(prevWeek, week),
      add: advice.filter((a) => a.rec.kind === 'increase'), stalled: advice.filter((a) => a.rec.kind === 'deload'),
      byRecent: [...data.sessions].sort((a, b) => b[1].at(-1)!.date.localeCompare(a[1].at(-1)!.date)).map(([id]) => id),
    }
  }, [data, ready, get])

  if (!data || !view) return null
  if (!view.byRecent.length) return <Page title="Прогрес"><ProgressTabs value="lifts" /><Empty title="Поки що порожньо">Після першого завершеного тренування тут з’являться графіки й поради. <Link className="text-ink underline underline-offset-4" to="/">До тренування</Link></Empty></Page>

  const id = picked ?? view.byRecent[0]
  const ex = get(id)
  const from = rangeStart(range)
  const weightAt = (date: string) => (data.weights.findLast((w) => w.id <= date.slice(0, 10)) ?? data.weights[0])?.weight
  const value = (s: SessionStats): number | null => {
    if (metric !== 'relative') return s[metric]
    const bw = s.bodyweight ?? weightAt(s.date)
    return s.e1rm !== null && bw ? s.e1rm / bw : null
  }
  const points = (view.stats.get(id) ?? []).filter((s) => s.sets && new Date(s.date) >= from).flatMap((s) => { const v = value(s); return v === null ? [] : [{ date: s.date, value: v }] })
  const metrics: Metric[] = ['e1rm', 'working', 'tonnage', 'maxReps', 'relative']

  const inRange = [...view.stats].map(([exId, s]) => ({ muscle: get(exId).muscle, list: s.filter((x) => new Date(x.date) >= from) }))
  const firstDate = Math.min(Date.now(), ...inRange.flatMap((x) => x.list.map((s) => new Date(s.date).getTime())))
  const weeks = Math.max(1, Math.round((weekStart(new Date()).getTime() - weekStart(new Date(firstDate)).getTime()) / (7 * 86_400_000)) + 1)
  const perMuscle = (Object.keys(MUSCLES) as Muscle[]).map((m) => ({ m, n: inRange.filter((x) => x.muscle === m).flatMap((x) => x.list).reduce((a, s) => a + s.sets, 0) / weeks })).sort((a, b) => b.n - a.n)
  const maxSets = Math.max(1, ...perMuscle.map((x) => x.n))

  return (
    <Page title="Прогрес">
      <ProgressTabs value="lifts" />
      <div className="grid grid-cols-2 gap-3">
        <Tile label="Тренувань цього тижня" value={num(view.count)} sub={`минулого: ${view.prevCount}`} />
        <Tile label="Тоннаж цього тижня" value={kg(Math.round(view.tonnage))} sub={`минулого: ${kg(Math.round(view.prevTonnage))}`} />
      </div>

      {(view.add.length > 0 || view.stalled.length > 0) && (
        <section className="card !pb-1">
          <h2 className="h2">Наступного разу</h2>
          <ul>
            {[...view.add, ...view.stalled].map(({ id: exId, rec }) => (
              <li key={exId} className="flex min-h-13 items-center gap-3 border-b border-line last:border-0">
                <span className={rec.kind === 'increase' ? 'text-good' : 'text-warn'}><Icon name={rec.kind === 'increase' ? 'up' : 'down'} size={20} /></span>
                <span className="min-w-0 flex-1 py-2"><span className="block font-medium">{get(exId).name}</span><span className="text-[14px] text-muted">{rec.kind === 'increase' ? 'час змінити вагу' : 'застій, розвантаження'}</span></span>
                <span className="font-semibold tabular-nums">{loadLabel(rec.weight!, get(exId).loadType)}{rec.weight ? ' кг' : ''}</span>
              </li>
            ))}
          </ul>
        </section>
      )}

      {view.recs.length > 0 && (
        <section className="card !pb-1">
          <h2 className="h2">Рекорди за 30 днів</h2>
          <ul>{view.recs.map(({ id: exId, r }) => (
            <li key={exId + r.workoutId} className="flex min-h-13 items-center gap-3 border-b border-line last:border-0">
              <span className="text-accent-text"><Icon name="star" size={20} /></span>
              <span className="min-w-0 flex-1 py-2"><span className="block font-medium">{get(exId).name}</span><span className="text-[14px] text-muted">{recordLabel(r)}</span></span>
              <span className="text-[14px] text-muted">{day(r.date)}</span>
            </li>))}</ul>
        </section>
      )}

      <div className="pt-3"><Segmented label="Період" value={range} options={RANGES} onChange={setRange} /></div>
      <label className="block"><span className="sr-only">Вправа</span>
        <select className="field !bg-surface font-semibold" value={id} onChange={(e) => setPicked(e.target.value)}>{view.byRecent.map((x) => <option key={x} value={x}>{get(x).name}</option>)}</select></label>
      <div className="no-scrollbar -mx-4 flex gap-2 overflow-x-auto px-4">
        {metrics.map((m) => <button key={m} type="button" className="chip" aria-pressed={m === metric} onClick={() => setMetric(m)}>{metricName(m, ex)}</button>)}
      </div>
      <section className="card">
        <h2 className="h2 mb-2">{metricName(metric, ex)}</h2>
        {(metric === 'e1rm' || metric === 'relative') && <p className="-mt-1 mb-2 text-[14px] text-muted">Розрахунок за найкращим підходом: стільки можна підняти один раз.</p>}
        {points.length ? <TrendChart points={points} name={metricName(metric, ex)} unit={metric === 'maxReps' ? '' : metric === 'relative' ? '×' : 'кг'} digits={metric === 'relative' ? 2 : metric === 'tonnage' ? 0 : 1} />
          : <p className="py-6 text-center text-muted">{metric === 'relative' || ex.loadType !== 'external' ? 'Немає даних. Перевір, чи записана вага тіла і чи є підходи до 15 повторень.' : metric === 'e1rm' ? 'Макс. вагу рахуємо за підходами до 15 повторень. За цей період їх немає.' : 'За цей період немає тренувань із цією вправою.'}</p>}
      </section>

      <section className="card">
        <h2 className="h2">Робочі підходи на тиждень</h2>
        <p className="text-[14px] text-muted">У середньому за вибраний період</p>
        <ul className="mt-3 space-y-2">
          {perMuscle.map(({ m, n }) => (
            <li key={m} className="grid grid-cols-[104px_1fr] items-center gap-3 text-[14px]">
              <span>{MUSCLES[m]}</span>
              <span className="flex items-center gap-2"><span className="h-4 rounded-r bg-[var(--series-1)]" style={{ width: `${(n / maxSets) * 80}%` }} /><span className="tabular-nums">{num(n, 1)}</span></span>
            </li>
          ))}
        </ul>
      </section>
    </Page>
  )
}

export const Tile = ({ label, value, sub }: { label: string; value: string; sub?: string }) => (
  <div className="card !p-4"><div className="text-[14px] text-muted">{label}</div><div className="mt-1 text-[26px] leading-tight font-semibold">{value}</div>{sub && <div className="text-[14px] text-muted">{sub}</div>}</div>
)
