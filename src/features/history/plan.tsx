import { useLiveQuery } from 'dexie-react-hooks'
import { useEffect, useState } from 'react'
import { db } from '../../db/db.ts'
import { templates } from '../../db/repo.ts'
import type { Plan, PlanDay } from '../../domain/calendar.ts'
import { UNNAMED } from '../../domain/groups.ts'
import { api } from '../../sync/api.ts'
import { attempt } from '../../sync/service.ts'
import { Segmented, Sheet, useToast } from '../../ui/kit.tsx'
import { PushCard } from '../bros/push.tsx'

export const WEEK = ['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Нд']
const KEY = 'plan'
const LEADS = [['0', 'Вчасно'], ['30', '30 хв'], ['60', '1 год'], ['120', '2 год']] as const
const zone = () => Intl.DateTimeFormat().resolvedOptions().timeZone

/** План лежить на сервері, бо нагадує він. Копія на пристрої — щоб календар працював і без мережі. */
const keep = (plan: Plan | null) => (plan ? db.meta.put({ key: KEY, value: JSON.stringify(plan) }) : db.meta.delete(KEY))
const savePlan = (plan: Plan) => attempt(async () => { await api('PUT', '/plan', plan); await keep(plan) })
export function usePlan(): Plan | null {
  useEffect(() => {
    void attempt(async () => {
      const { plan } = await api<{ plan: Plan | null }>('GET', '/plan')
      await keep(plan)
      // В іншому поясі нагадування мають приходити за тамтешнім часом
      if (plan?.days.length && plan.tz !== zone()) await savePlan({ ...plan, tz: zone() })
    })
  }, [])
  return useLiveQuery(async () => { const row = await db.meta.get(KEY); return row ? (JSON.parse(row.value) as Plan) : null }) ?? null
}

/** names — як називаються тренування в історії */
export function PlanSheet({ plan, names, onClose }: { plan: Plan | null; names: string[]; onClose: () => void }) {
  const toast = useToast()
  const [days, setDays] = useState<PlanDay[]>(plan?.days ?? [])
  const [lead, setLead] = useState(String(plan?.lead ?? 60) as (typeof LEADS)[number][0])
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const tpl = useLiveQuery(templates)
  const known = [...new Set([...(tpl ?? []).map((t) => t.name), ...names, ...days.flatMap((d) => d.title ?? [])])].filter((n) => n !== UNNAMED).map((n) => n.slice(0, 60))
  const change = (day: number, p: Partial<PlanDay>) => setDays(days.map((d) => (d.day === day ? { ...d, ...p } : d)))
  const toggle = (day: number) => setDays(days.some((d) => d.day === day) ? days.filter((d) => d.day !== day) : [...days, { day, at: days.at(-1)?.at ?? '18:00', title: null }].sort((a, b) => a.day - b.day))
  return (
    <Sheet title="План тренувань" onClose={onClose}>
      <form className="space-y-4" onSubmit={async (e) => {
        e.preventDefault()
        setBusy(true)
        const err = await savePlan({ tz: zone(), lead: Number(lead), days })
        setBusy(false)
        if (err) return setError(err)
        toast({ text: days.length ? 'План збережено' : 'План прибрано' })
        onClose()
      }}>
        <div><p className="mb-2 text-[14px] text-muted">У які дні ти тренуєшся?</p>
          <div role="group" aria-label="Дні" className="grid grid-cols-7 gap-1">{WEEK.map((w, i) => (
            <button key={w} type="button" className="chip !min-h-11 justify-center !bg-raised !px-0 text-center aria-pressed:!bg-ink" aria-pressed={days.some((d) => d.day === i + 1)} onClick={() => toggle(i + 1)}>{w}</button>))}</div></div>
        {days.length > 0 && (
          <ul className="space-y-2">{days.map((d) => (
            <li key={d.day} className="flex items-center gap-2"><span className="w-7 flex-none font-semibold">{WEEK[d.day - 1]}</span>
              <input type="time" required className="field !w-28 flex-none" aria-label={`Час: ${WEEK[d.day - 1]}`} value={d.at} onChange={(e) => change(d.day, { at: e.target.value })} />
              <select className="field min-w-0 flex-1" aria-label={`Тренування: ${WEEK[d.day - 1]}`} value={d.title ?? ''} onChange={(e) => change(d.day, { title: e.target.value || null })}>
                <option value="">Будь-яке</option>{known.map((n) => <option key={n}>{n}</option>)}</select></li>))}</ul>)}
        {days.length > 0 && <div><p className="mb-2 text-[14px] text-muted">За скільки нагадати?</p><Segmented label="Нагадати" value={lead} options={LEADS} onChange={setLead} /></div>}
        {days.length > 0 && <PushCard why="Без них нагадування не прийде." />}
        {error && <p role="alert" className="text-bad">{error}</p>}
        <button className="btn btn-main w-full" disabled={busy || (!days.length && !plan?.days.length)}>Зберегти</button>
      </form>
    </Sheet>
  )
}
