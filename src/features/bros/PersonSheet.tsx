import { useEffect, useState } from 'react'
import { api } from '../../sync/api.ts'
import { attempt } from '../../sync/service.ts'
import { day, kg, num, time } from '../../ui/format.ts'
import { Sheet, useToast } from '../../ui/kit.tsx'
import { type Lift, type MonthPost, type Person, removeBro, unpostMonth } from './bros.ts'

export const signed = (n: number) => `${n > 0 ? '+' : n < 0 ? '−' : '±'}${num(Math.abs(n), 1)}\u00a0кг`
export const monthName = (iso: string) => new Date(`${iso.slice(0, 7)}-01T00:00`).toLocaleDateString('uk-UA', { month: 'long', year: 'numeric' })

export const Avatar = ({ name, on }: { name: string; on?: boolean }) => (
  <span className="relative grid size-10 flex-none place-items-center rounded-full bg-raised font-bold" aria-hidden="true">{[...name][0]?.toUpperCase()}{on && <span className="absolute right-0 bottom-0 size-3 rounded-full border-2 border-surface bg-[var(--good)]" />}</span>
)

export function PostView({ post }: { post: Pick<MonthPost, 'weight_from' | 'weight_to' | 'workouts'> & { lifts: Lift[] } }) {
  const row = 'flex min-h-11 items-center gap-3 border-t border-line first:border-0'
  return (
    <ul>
      {post.weight_from !== null && post.weight_to !== null && <li className={row}><span className="flex-1">Вага тіла<span className="block text-[14px] text-muted">{num(post.weight_from, 1)} → {kg(post.weight_to)}</span></span><span className="font-bold tabular-nums">{signed(post.weight_to - post.weight_from)}</span></li>}
      {post.lifts.map((l) => <li key={l.name} className={row}><span className="min-w-0 flex-1 py-1">{l.name}<span className="block text-[14px] text-muted">1ПМ {num(l.from, 1)} → {kg(l.to)}</span></span><span className="font-bold tabular-nums">{signed(l.to - l.from)}</span></li>)}
      <li className={row}><span className="flex-1">Тренувань за 30 днів</span><span className="font-bold tabular-nums">{post.workouts}</span></li>
    </ul>
  )
}

export function PersonSheet({ id, onClose }: { id: string; onClose: () => void }) {
  const toast = useToast()
  const [p, setP] = useState<Person | null>(null)
  const [error, setError] = useState<string | null>(null)
  useEffect(() => { void attempt(async () => setP(await api<Person>('GET', `/bros/people/${encodeURIComponent(id)}`))).then(setError) }, [id])
  const finish = async (fn: () => Promise<string | null>, done: string) => { const e = await fn(); toast(e ? { text: e, tone: 'bad' } : { text: done }); if (!e) onClose() }
  return (
    <Sheet title={p ? `${p.name}${p.me ? ' (ти)' : ''}` : 'Братва'} onClose={onClose}>
      {!p ? <p className={`py-6 text-center ${error ? 'text-bad' : 'text-muted'}`}>{error ?? 'Завантажую…'}</p> : (
        <div className="space-y-4">
          <p className={p.gym_since ? 'text-good' : 'text-muted'}>{p.gym_since ? `Зараз у залі, з ${time(p.gym_since)}` : p.month.last_at ? `Останнє тренування: ${day(p.month.last_at)}` : 'За 30 днів тренувань немає'}</p>
          <dl className="grid grid-cols-2 gap-3">{[['Тренувань за 30 днів', num(p.month.workouts)], ['Тоннаж за 30 днів', kg(p.month.tonnage)]].map(([k, v]) => <div key={k} className="rounded-xl bg-raised p-3"><dt className="text-[14px] text-muted">{k}</dt><dd className="mt-1 text-xl font-semibold">{v}</dd></div>)}</dl>
          <section><h3 className="h2">Силові, 1ПМ за 90 днів</h3>
            {p.lifts.length ? <ul className="mt-1">{p.lifts.map((l) => <li key={l.name} className="flex min-h-11 items-center gap-3 border-t border-line first:border-0"><span className="min-w-0 flex-1">{l.name}</span><span className="font-bold tabular-nums">{kg(l.e1rm)}</span></li>)}</ul> : <p className="text-muted">Поки немає підходів із вагою.</p>}</section>
          {p.post && <section className="rounded-2xl bg-raised p-4"><h3 className="h2">Прогрес: {monthName(p.post.month)}</h3><div className="mt-1"><PostView post={p.post} /></div>
            {p.me && <button type="button" className="mt-2 min-h-11 text-[14px] text-muted underline underline-offset-4" onClick={() => void finish(unpostMonth, 'Допис прибрано')}>Прибрати допис</button>}</section>}
          {!p.me && <button type="button" className="btn btn-bad w-full" onClick={() => confirm(`Прибрати ${p.name} з братви? Ви перестанете бачити прогрес одне одного.`) && void finish(() => removeBro(p.id), 'Прибрано з братви')}>Прибрати з братви</button>}
        </div>
      )}
    </Sheet>
  )
}
