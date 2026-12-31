import { useLiveQuery } from 'dexie-react-hooks'
import { useState } from 'react'
import { bodyWeights, measurements, removeBodyWeight, removeMeasurements, saveBodyWeight, saveMeasurements } from '../../db/repo.ts'
import { dateKey, rollingAverage } from '../../domain/stats.ts'
import { MEASURES, type Measure } from '../../domain/types.ts'
import { day, kg, num, parseNum } from '../../ui/format.ts'
import { Icon, Page, Segmented, Sheet, Stepper, useToast } from '../../ui/kit.tsx'
import { ProgressTabs } from '../shared.tsx'
import { rangeStart, RANGES, TrendChart, type Range } from '../../ui/TrendChart.tsx'

const KEYS = Object.keys(MEASURES) as Measure[]

export function BodyPage() {
  const weights = useLiveQuery(bodyWeights)
  const measures = useLiveQuery(measurements)
  const [range, setRange] = useState<Range>('3')
  const [measure, setMeasure] = useState<Measure>('waist')
  const [adding, setAdding] = useState(false)
  if (!weights || !measures) return null
  const from = dateKey(rangeStart(range))
  // Середнє рахуємо до фільтра, щоб перші точки періоду мали повне вікно
  const points = rollingAverage(weights.map((w) => ({ date: w.id, value: w.weight }))).filter((p) => p.date >= from)
  const series = (m: Measure) => measures.flatMap((r) => (r[m] == null ? [] : [{ date: r.id, value: r[m] }]))
  const shown = series(measure).filter((p) => p.date >= from)
  return (
    <Page title="Прогрес">
      <ProgressTabs value="body" />
      <WeightForm key={weights.at(-1)?.updated_at ?? 'none'} last={weights.at(-1)?.weight ?? null} today={weights.at(-1)?.id === dateKey(new Date())} />
      <div className="pt-3"><Segmented label="Період" value={range} options={RANGES} onChange={setRange} /></div>
      <section className="card">
        <h2 className="h2 mb-2">Вага тіла</h2>
        {points.length ? <TrendChart points={points} name="Вага" unit="кг" /> : <p className="py-6 text-center text-muted">За цей період записів немає.</p>}
      </section>
      <section className="card">
        <div className="flex items-center justify-between"><h2 className="h2">Заміри, см</h2><button type="button" className="btn" onClick={() => setAdding(true)}><Icon name="plus" size={20} />Записати</button></div>
        <ul className="mt-2">
          {KEYS.map((m) => {
            const s = series(m)
            const last = s.at(-1)
            const prev = s.at(-2)
            return (
              <li key={m} className="border-b border-line last:border-0">
                <button type="button" aria-pressed={m === measure} onClick={() => setMeasure(m)} className="flex min-h-12 w-full items-center gap-3 text-left text-muted aria-pressed:font-semibold aria-pressed:text-ink">
                  <span className="flex-1">{MEASURES[m]}</span>
                  {last && prev && <span className="text-[14px] text-muted tabular-nums">{last.value > prev.value ? '+' : last.value < prev.value ? '−' : '±'}{num(Math.abs(last.value - prev.value), 1)}</span>}
                  <span className="min-w-12 text-right tabular-nums">{last ? num(last.value, 1) : '—'}</span>
                </button>
              </li>
            )
          })}
        </ul>
        {shown.length > 0 && <div className="mt-4"><h3 className="mb-1 font-semibold">{MEASURES[measure]}</h3><TrendChart points={shown} name={MEASURES[measure]} unit="см" /></div>}
      </section>
      <Entries weights={weights.map((w) => ({ id: w.id, text: kg(w.weight), remove: () => removeBodyWeight(w.id) }))} measures={measures.map((r) => ({ id: r.id, text: `${KEYS.filter((k) => r[k] != null).length} замірів`, remove: () => removeMeasurements(r.id) }))} />
      {adding && <MeasureSheet onClose={() => setAdding(false)} last={Object.fromEntries(KEYS.map((m) => [m, series(m).at(-1)?.value]))} />}
    </Page>
  )
}

function WeightForm({ last, today }: { last: number | null; today: boolean }) {
  const [v, setV] = useState(last)
  const toast = useToast()
  return (
    <section className="card">
      <Stepper label={today ? 'Вага сьогодні, кг (уже записана)' : 'Вага сьогодні, кг'} value={v} onChange={setV} step={0.1} min={20} max={400} />
      <button type="button" className="btn btn-main mt-3 w-full" disabled={!v} onClick={async () => { await saveBodyWeight(v!); toast({ text: `Вагу записано: ${kg(v!)}` }) }}>{today ? 'Оновити вагу' : 'Записати вагу'}</button>
    </section>
  )
}

function MeasureSheet({ last, onClose }: { last: Partial<Record<string, number>>; onClose: () => void }) {
  const [v, setV] = useState<Partial<Record<Measure, string>>>({})
  const filled = KEYS.filter((k) => v[k]?.trim())
  const bad = filled.some((k) => !parseNum(v[k]!))
  return (
    <Sheet title="Заміри сьогодні, см" onClose={onClose}>
      <form className="space-y-3" onSubmit={async (e) => { e.preventDefault(); await saveMeasurements(Object.fromEntries(filled.map((k) => [k, parseNum(v[k]!)]))); onClose() }}>
        <p className="text-muted">Заповни лише те, що поміряв. Сірим показано попередній замір.</p>
        {KEYS.map((k) => (
          <label key={k} className="flex items-center gap-3"><span className="flex-1">{MEASURES[k]}</span>
            <input className="field !w-28 text-right" inputMode="decimal" placeholder={last[k] !== undefined ? num(last[k]!, 1) : ''} value={v[k] ?? ''} onChange={(e) => setV({ ...v, [k]: e.target.value })} /></label>
        ))}
        {bad && <p className="text-bad">Впиши числа, наприклад 82,5.</p>}
        <button className="btn btn-main w-full" disabled={!filled.length || bad}>Зберегти заміри</button>
      </form>
    </Sheet>
  )
}

interface Entry { id: string; text: string; remove: () => Promise<void> }
function Entries({ weights, measures }: { weights: Entry[]; measures: Entry[] }) {
  const all = [...weights, ...measures].sort((a, b) => b.id.localeCompare(a.id)).slice(0, 60)
  if (!all.length) return null
  return (
    <details className="card !py-2"><summary className="flex min-h-11 cursor-pointer items-center font-medium">Усі записи</summary>
      <ul>{all.map((e) => (
        <li key={e.id + e.text} className="flex min-h-12 items-center gap-3 border-t border-line"><span className="flex-1 text-muted">{day(e.id)}</span><span className="tabular-nums">{e.text}</span>
          <button type="button" className="grid size-11 place-items-center text-muted" aria-label={`Видалити запис за ${day(e.id)}`} onClick={() => confirm(`Видалити запис за ${day(e.id)}: ${e.text}?`) && void e.remove()}><Icon name="close" size={20} /></button></li>
      ))}</ul></details>
  )
}
