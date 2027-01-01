import { useEffect, useState } from 'react'
import { api } from '../../sync/api.ts'
import { attempt } from '../../sync/service.ts'
import { day, kg, num, time } from '../../ui/format.ts'
import { Sheet, useToast } from '../../ui/kit.tsx'
import { by } from '../../ui/look.ts'
import { type Person, removeBro, unpostMonth, useBros } from './bros.ts'
import { MonthCard } from './card.tsx'
import { PlaceMap } from './place.tsx'
import { Avatar, Seen } from './profile.tsx'

export function PersonSheet({ id, onClose }: { id: string; onClose: () => void }) {
  const toast = useToast()
  const [p, setP] = useState<Person | null>(null)
  const [error, setError] = useState<string | null>(null)
  // Точка приходить на кілька секунд пізніше за сповіщення, тому беремо її з живих даних
  const live = useBros().data?.bros.find((b) => b.id === id)
  useEffect(() => { void attempt(async () => setP(await api<Person>('GET', `/bros/people/${encodeURIComponent(id)}`))).then(setError) }, [id])
  const finish = async (fn: () => Promise<string | null>, done: string) => { const e = await fn(); toast(e ? { text: e, tone: 'bad' } : { text: done }); if (!e) onClose() }
  return (
    <Sheet title={p ? `${p.name}${p.me ? ' (ти)' : ''}` : by('Братва', 'Сестринство')} onClose={onClose}>
      {!p ? <p className={`py-6 text-center ${error ? 'text-bad' : 'text-muted'}`}>{error ?? 'Завантажую…'}</p> : (
        <div className="space-y-4">
          <div className="flex items-center gap-4"><Avatar name={p.name} id={p.id} avatar={p.avatar} className="size-20 text-[28px]" /><div className="min-w-0 flex-1 space-y-1">
            {!p.me && <p><Seen bro={live ?? p} /></p>}
            {p.bio && <p className="break-words">{p.bio}</p>}
            <p className={p.gym_since ? 'text-good' : 'text-muted'}>{p.gym_since ? `Зараз у залі, з ${time(p.gym_since)}` : p.month.last_at ? `Останнє тренування: ${day(p.month.last_at)}` : 'За 30 днів тренувань немає'}</p></div></div>
          {live?.gym_since && live.place && <PlaceMap place={live.place} name={live.name} />}
          <dl className="grid grid-cols-2 gap-3">{[['Тренувань за 30 днів', num(p.month.workouts)], ['Тоннаж за 30 днів', kg(p.month.tonnage)]].map(([k, v]) => <div key={k} className="rounded-xl bg-raised p-3"><dt className="text-[14px] text-muted">{k}</dt><dd className="mt-1 text-xl font-semibold">{v}</dd></div>)}</dl>
          <section><h3 className="h2">Макс. вага за 90 днів</h3>
            {p.lifts.length ? <ul className="mt-1">{p.lifts.map((l) => <li key={l.name} className="flex min-h-11 items-center gap-3 border-t border-line first:border-0"><span className="min-w-0 flex-1">{l.name}</span><span className="font-bold tabular-nums">{kg(l.e1rm)}</span></li>)}</ul> : <p className="text-muted">Поки немає підходів із вагою.</p>}</section>
          {p.post && <section><MonthCard card={{ ...p.post, name: p.name, at: p.post.created_at }} className="w-full" />
            {p.me && <button type="button" className="mt-2 min-h-11 text-[14px] text-muted underline underline-offset-4" onClick={() => void finish(unpostMonth, 'Допис прибрано')}>Прибрати допис</button>}</section>}
          {!p.me && <button type="button" className="btn btn-bad w-full" onClick={() => confirm(`Прибрати ${p.name} ${by('з братви', 'із сестринства')}? Ви перестанете бачити прогрес одне одного.`) && void finish(() => removeBro(p.id), by('Прибрано з братви', 'Прибрано із сестринства'))}>{by('Прибрати з братви', 'Прибрати із сестринства')}</button>}
        </div>
      )}
    </Sheet>
  )
}
