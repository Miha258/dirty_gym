import { useEffect, useState } from 'react'
import { monthGrid, nextPlanned, weekday } from '../../domain/calendar.ts'
import type { TrainingDay } from '../../domain/days.ts'
import { dateKey } from '../../domain/stats.ts'
import { day, kg, plural } from '../../ui/format.ts'
import { Icon } from '../../ui/kit.tsx'
import { PlanSheet, usePlan, WEEK } from './plan.tsx'

/** Дні включно, YYYY-MM-DD; null — без межі */
export interface Range { from: string | null; to: string | null }
const monthName = (d: Date) => d.toLocaleDateString('uk-UA', { month: 'long', year: 'numeric' }).replace(/\s*р\.$/, '')

/**
 * Дотик до дня показує цей день, дотик до ще одного — проміжок між ними, стрілки — увесь місяць.
 * Підсумок стоїть одразу під сіткою, щоб результат дотику було видно без гортання.
 */
export function Calendar({ days, shown, range, custom, preset, onRange }: { days: TrainingDay[]; shown: TrainingDay[]; range: Range; custom: boolean; preset: string; onRange: (r: { from: string; to: string } | null) => void }) {
  const plan = usePlan()
  const now = new Date()
  const today = dateKey(now)
  const [planning, setPlanning] = useState(false)
  const end = new Date(`${(custom && range.to) || today}T00:00`)
  const [view, setView] = useState({ y: end.getFullYear(), m: end.getMonth() })
  // Готовий проміжок закінчується сьогодні, тож і календар повертаємо до сьогодні
  useEffect(() => { if (!custom) setView({ y: now.getFullYear(), m: now.getMonth() }) }, [custom, preset])
  const first = new Date(view.y, view.m, 1)
  const whole = (d: Date) => ({ from: dateKey(new Date(d.getFullYear(), d.getMonth(), 1)), to: dateKey(new Date(d.getFullYear(), d.getMonth() + 1, 0)) })
  const isMonth = custom && range.from === whole(end).from && range.to === whole(end).to
  const single = custom && range.from === range.to ? range.from : null
  const trained = new Set(days.map((d) => d.key))
  const oldest = (days.at(-1)?.key ?? today).slice(0, 7)
  const planned = (k: string) => (!trained.has(k) && k >= today ? plan?.days.find((p) => p.day === weekday(new Date(`${k}T00:00`))) : undefined)
  const next = plan && nextPlanned(plan, trained, now)
  const go = (by: number) => {
    const d = new Date(view.y, view.m + by, 1)
    setView({ y: d.getFullYear(), m: d.getMonth() })
    // Вибрано лише перший день: гортаємо, щоб знайти другий
    if (!single) onRange(whole(d))
  }
  const tap = (k: string) => {
    if (single === k) return onRange(null)
    onRange(single ? { from: single < k ? single : k, to: single < k ? k : single } : { from: k, to: k })
  }
  const title = isMonth ? monthName(end) : single ? day(single, true) : range.from ? `${day(range.from)} – ${day(range.to ?? today)}` : 'Весь час'
  const plans = single ? planned(single) : undefined
  const sum = (f: (d: TrainingDay) => number) => shown.reduce((a, d) => a + f(d), 0)
  const summary = shown.length
    ? [...(single ? [] : [plural(shown.length, 'тренування', 'тренування', 'тренувань')]), plural(sum((d) => d.sets), 'підхід', 'підходи', 'підходів'), ...(sum((d) => d.tonnage) ? [kg(Math.round(sum((d) => d.tonnage)))] : [])].join(', ')
    : plans ? `За планом: ${plans.title ?? 'тренування'} о ${plans.at}` : !single ? 'Тренувань немає' : single < today ? 'Тренування не було' : single === today ? 'Сьогодні тренування ще не було' : 'Нічого не заплановано'
  const arrow = 'grid size-11 place-items-center text-muted disabled:opacity-30'
  return (
    <section className="card" aria-label="Календар тренувань">
      <div className="flex items-center justify-between">
        <button type="button" className={arrow} aria-label="Попередній місяць" disabled={dateKey(first).slice(0, 7) <= oldest} onClick={() => go(-1)}><span className="rotate-90"><Icon name="chevron" size={20} /></span></button>
        <h2 className="h2 text-center first-letter:uppercase">{monthName(first)}</h2>
        <button type="button" className={arrow} aria-label="Наступний місяць" disabled={(view.y - now.getFullYear()) * 12 + view.m - now.getMonth() >= 2} onClick={() => go(1)}><span className="-rotate-90"><Icon name="chevron" size={20} /></span></button>
      </div>
      <div className="mt-1 grid grid-cols-7 gap-y-1 text-center">
        {WEEK.map((w) => <span key={w} aria-hidden="true" className="pb-1 text-[12px] text-muted">{w}</span>)}
        {monthGrid(view.y, view.m).map((d) => {
          const k = dateKey(d)
          const p = planned(k)
          const inside = custom && !isMonth && k >= range.from! && k <= range.to!
          const look = trained.has(k) ? 'bg-accent font-semibold text-accent-ink' : p ? 'border-2 border-accent-text' : k === today ? '' : 'text-muted'
          return (
            <button key={k} type="button" aria-pressed={inside} aria-label={`${day(k)}: ${trained.has(k) ? 'тренування' : p ? `за планом ${p.title ?? 'тренування'} о ${p.at}` : 'без тренування'}`} onClick={() => tap(k)}
              className={`grid place-items-center py-0.5 ${inside ? 'bg-raised' : ''} ${k === range.from ? 'rounded-l-full' : ''} ${k === range.to ? 'rounded-r-full' : ''} ${d.getMonth() === view.m || trained.has(k) ? '' : 'opacity-55'}`}>
              <span className={`grid size-9 place-items-center rounded-full text-[15px] tabular-nums ${look} ${k === today ? 'font-extrabold underline decoration-2 underline-offset-4' : ''} ${single === k ? 'ring-2 ring-ink' : ''}`}>{d.getDate()}</span>
            </button>
          )
        })}
      </div>
      <p aria-hidden="true" className="mt-2 flex gap-4 text-[13px] text-muted"><span className="flex items-center gap-1.5"><span className="size-3 rounded-full bg-accent" />було тренування</span><span className="flex items-center gap-1.5"><span className="size-3 rounded-full border-2 border-accent-text" />за планом</span></p>
      <div role="status" className="mt-3 border-t border-line pt-3"><p className="font-semibold first-letter:uppercase">{title}</p><p className="text-[14px]">{summary}</p></div>
      <p className="mt-1 text-[14px] text-muted">{single ? 'Торкнись іншого дня, щоб вибрати проміжок.' : 'Торкнись дня, щоб побачити лише його.'}{!custom && next && ` Наступне за планом: ${WEEK[next.day.day - 1].toLowerCase()}, ${day(next.date.toISOString())} о ${next.day.at}${next.day.title ? `, ${next.day.title}` : ''}.`}</p>
      <button type="button" className="btn mt-3 w-full" onClick={() => setPlanning(true)}>{plan?.days.length ? 'План і нагадування' : 'Додати план і нагадування'}</button>
      {planning && <PlanSheet plan={plan} names={[...new Set(days.flatMap((d) => d.workouts.map((w) => w.name.trim())))].filter(Boolean)} onClose={() => setPlanning(false)} />}
    </section>
  )
}
