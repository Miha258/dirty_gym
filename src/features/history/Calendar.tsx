import { useState } from 'react'
import { useNavigate } from 'react-router'
import { monthGrid, nextPlanned, weekday } from '../../domain/calendar.ts'
import type { Entry, Group } from '../../domain/groups.ts'
import { dateKey } from '../../domain/stats.ts'
import { day, plural } from '../../ui/format.ts'
import { Icon, Sheet } from '../../ui/kit.tsx'
import { PlanSheet, usePlan, WEEK } from './plan.tsx'

/** Місяць: зафарбовані дні з тренуваннями, обведені — заплановані */
export function Calendar({ groups }: { groups: Group[] }) {
  const navigate = useNavigate()
  const plan = usePlan()
  const now = new Date()
  const [shift, setShift] = useState(0)
  const [planning, setPlanning] = useState(false)
  const [picked, setPicked] = useState<Entry[] | null>(null)
  const byDay = new Map<string, Entry[]>()
  for (const e of groups.flatMap((g) => g.entries)) { const k = dateKey(new Date(e.workout.started_at)); byDay.set(k, [...(byDay.get(k) ?? []), e]) }
  const today = dateKey(now)
  const first = new Date(now.getFullYear(), now.getMonth() + shift, 1)
  const grid = monthGrid(first.getFullYear(), first.getMonth())
  const month = dateKey(first).slice(0, 7)
  const count = [...byDay].reduce((a, [k, list]) => a + (k.startsWith(month) ? list.length : 0), 0)
  const oldest = [...byDay.keys()].sort()[0]?.slice(0, 7) ?? month
  const next = plan && nextPlanned(plan, new Set(byDay.keys()), now)
  const arrow = 'grid size-11 place-items-center text-muted disabled:opacity-30'
  return (
    <section className="card" aria-label="Календар тренувань">
      <div className="flex items-center justify-between">
        <button type="button" className={arrow} aria-label="Попередній місяць" disabled={month <= oldest} onClick={() => setShift(shift - 1)}><span className="rotate-90"><Icon name="chevron" size={20} /></span></button>
        <h2 className="h2 text-center first-letter:uppercase" aria-live="polite">{first.toLocaleDateString('uk-UA', { month: 'long', year: 'numeric' }).replace(/\s*р\.$/, '')}</h2>
        <button type="button" className={arrow} aria-label="Наступний місяць" disabled={shift >= 2} onClick={() => setShift(shift + 1)}><span className="-rotate-90"><Icon name="chevron" size={20} /></span></button>
      </div>
      <div className="mt-1 grid grid-cols-7 justify-items-center gap-y-1 text-center">
        {WEEK.map((w) => <span key={w} aria-hidden="true" className="pb-1 text-[12px] text-muted">{w}</span>)}
        {grid.map((d, i) => {
          if (!d) return <span key={`e${i}`} />
          const k = dateKey(d)
          const list = byDay.get(k)
          const planned = !list && k >= today ? plan?.days.find((p) => p.day === weekday(d)) : undefined
          const base = `grid size-10 place-items-center rounded-full text-[15px] tabular-nums ${k === today ? 'font-extrabold underline decoration-2 underline-offset-4' : ''}`
          if (list) return <button key={k} type="button" className={`${base} bg-accent font-semibold text-accent-ink`} aria-label={`${day(k)}: ${list.map((e) => e.title).join(', ')}`} onClick={() => (list.length > 1 ? setPicked(list) : void navigate(`/history/${list[0].workout.id}`))}>{d.getDate()}</button>
          if (planned) return <button key={k} type="button" className={`${base} border-2 border-accent-text`} aria-label={`${day(k)}: за планом ${planned.title ?? 'тренування'} о ${planned.at}`} onClick={() => setPlanning(true)}>{d.getDate()}</button>
          return <span key={k} className={`${base} ${k === today ? '' : 'text-muted'}`}>{d.getDate()}</span>
        })}
      </div>
      <p className="mt-3 text-[14px] text-muted">{count ? `За місяць: ${plural(count, 'тренування', 'тренування', 'тренувань')}.` : 'Цього місяця тренувань немає.'}{next && ` Наступне за планом: ${WEEK[next.day.day - 1].toLowerCase()}, ${day(next.date.toISOString())} о ${next.day.at}${next.day.title ? `, ${next.day.title}` : ''}.`}</p>
      <button type="button" className="btn mt-3 w-full" onClick={() => setPlanning(true)}>{plan?.days.length ? 'План і нагадування' : 'Додати план і нагадування'}</button>
      {planning && <PlanSheet plan={plan} names={groups.map((g) => g.title)} onClose={() => setPlanning(false)} />}
      {picked && <Sheet title={day(picked[0].workout.started_at, true)} onClose={() => setPicked(null)}><ul className="space-y-2">{picked.map((e) => (
        <li key={e.workout.id}><button type="button" className="btn w-full" onClick={() => void navigate(`/history/${e.workout.id}`)}>{e.title}</button></li>))}</ul></Sheet>}
    </section>
  )
}
