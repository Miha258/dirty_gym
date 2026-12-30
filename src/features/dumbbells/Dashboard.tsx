import { useState } from 'react'
import { kg, num, plural } from '../../ui/format.ts'
import { Segmented, useToast } from '../../ui/kit.tsx'
import { type Participant, shareTraining, useDashboard } from './groups.ts'

type Metric = 'workouts' | 'tonnage' | 'average'
const photos = (n: number) => `${num(n)} фото`
const workouts = (n: number) => plural(n, 'тренування', 'тренування', 'тренувань')
const show = (m: Metric, v: number) => (m === 'tonnage' ? kg(v) : num(v, 1))

export function Dashboard({ id }: { id: string }) {
  const toast = useToast()
  const [days, setDays] = useState<'7' | '30'>('7')
  const [metric, setMetric] = useState<Metric>('workouts')
  const { data, error, reload } = useDashboard(id, days)
  const me = data?.members.find((m) => m.me)
  const share = async (on: boolean) => { const e = await shareTraining(id, on); if (e) toast({ text: e, tone: 'bad' }); await reload() }
  const sum = (k: 'workouts' | 'tonnage' | 'photos') => data!.members.reduce((a, m) => a + (m[k] ?? 0), 0)
  return (
    <>
      <Segmented label="Період" value={days} options={[['7', '7 днів'], ['30', '30 днів']]} onChange={setDays} />
      {!data ? <p className="py-6 text-center text-muted">{error ? 'Не вдалося завантажити дашборд.' : 'Завантажую…'}</p> : (
        <>
          {me && !me.shares && (
            <section className="card space-y-3"><p>Твої тренування група не бачить. Якщо ввімкнути, вона побачить їхню кількість і тоннаж, без вправ і ваги тіла.</p>
              <button type="button" className="btn btn-main w-full" onClick={() => void share(true)}>Показувати групі</button></section>
          )}
          <section className="card" aria-label="Разом у групі">
            <h2 className="text-[14px] text-muted">Разом у групі</h2>
            <p className="mt-1 text-[26px] leading-tight font-semibold">{workouts(sum('workouts'))}</p>
            <p className="text-muted">{kg(sum('tonnage'))} піднято, {photos(sum('photos'))} додано</p>
          </section>
          <section className="card space-y-3">
            <Segmented label="Показник" value={metric} options={[['workouts', 'Тренування'], ['tonnage', 'Тоннаж'], ['average', 'Оцінка фото']]} onChange={setMetric} />
            <Board members={data.members} metric={metric} />
          </section>
          {me?.shares && <button type="button" className="min-h-11 text-[14px] text-muted underline underline-offset-4" onClick={() => void share(false)}>Не показувати групі мої тренування</button>}
        </>
      )}
    </>
  )
}

function Board({ members, metric }: { members: Participant[]; metric: Metric }) {
  const ranked = members.filter((m) => m[metric] !== null).sort((a, b) => b[metric]! - a[metric]! || a.nickname.localeCompare(b.nickname, 'uk'))
  const rest = members.filter((m) => m[metric] === null)
  // Оцінка має власну шкалу 0–10, решта порівнюється з найбільшим значенням
  const max = metric === 'average' ? 10 : Math.max(1, ...ranked.map((m) => m[metric]!))
  const place = (v: number) => ranked.findIndex((m) => m[metric] === v) + 1
  return (
    <ol aria-label="Усі учасники">
      {ranked.map((m) => (
        <li key={m.id} className="border-t border-line py-3 first:border-0 first:pt-0">
          <div className="flex items-baseline gap-2">
            <span className="w-6 flex-none font-bold text-muted tabular-nums">{place(m[metric]!)}</span>
            <span className="min-w-0 flex-1 font-semibold break-words">{m.nickname}{m.me && ' (ти)'}</span>
            <span className="font-bold tabular-nums">{show(metric, m[metric]!)}</span>
          </div>
          <div className="mt-1.5 ml-8 h-2"><div className="h-full rounded-r bg-[var(--series-1)]" style={{ width: `${(m[metric]! / max) * 100}%` }} /></div>
          {metric === 'average' && <div className="mt-1 ml-8 text-[14px] text-muted">{photos(m.photos)}</div>}
        </li>
      ))}
      {rest.map((m) => (
        <li key={m.id} className="flex items-baseline gap-2 border-t border-line py-3 text-muted first:border-0 first:pt-0">
          <span className="w-6 flex-none">—</span><span className="min-w-0 flex-1 break-words">{m.nickname}{m.me && ' (ти)'}</span><span className="text-[14px]">{metric === 'average' ? 'ще без фото' : 'не показує'}</span>
        </li>
      ))}
    </ol>
  )
}
