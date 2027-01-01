import { useLiveQuery } from 'dexie-react-hooks'
import { useState } from 'react'
import { Link } from 'react-router'
import { activeWorkout, startWorkout, templates, workoutExercises, workouts } from '../../db/repo.ts'
import { day } from '../../ui/format.ts'
import { Icon, Page } from '../../ui/kit.tsx'
import { LOGO } from '../../ui/look.ts'
import { GymStatus, useEnterGym } from '../bros/alerts.tsx'
import { UNNAMED } from '../../domain/groups.ts'
import { useExercises } from '../shared.tsx'
import { ActiveWorkout } from './ActiveWorkout.tsx'

export function TodayPage() {
  const active = useLiveQuery(activeWorkout)
  if (active === undefined) return null
  return active ? <ActiveWorkout key={active.id} workout={active} /> : <Start />
}

function Start() {
  const { get } = useExercises()
  const [busy, setBusy] = useState(false)
  const enterGym = useEnterGym()
  const tpl = useLiveQuery(templates)
  const recent = useLiveQuery(async () => {
    const list = (await workouts()).slice(0, 4)
    return Promise.all(list.map(async (w) => ({ ...w, exerciseIds: (await workoutExercises(w.id)).map((e) => e.exercise_id) })))
  })
  // Подвійний дотик не має створити два тренування
  const start = async (name: string, ids: string[]) => { if (!busy) { setBusy(true); await startWorkout(name, ids); void enterGym() } }
  const names = (ids: string[]) => ids.map((id) => get(id).name).join(', ') || 'Без вправ'
  if (!tpl || !recent) return null
  const row = 'card flex w-full items-center justify-between gap-3 text-left active:brightness-95'
  return (
    <Page title={new Date().toLocaleDateString('uk-UA', { weekday: 'long', day: 'numeric', month: 'long' }).replace(/^./, (c) => c.toUpperCase())} action={<img src={LOGO} alt="Dirty Gym" className="size-11 flex-none" />}>
      <button type="button" data-tour="start" className="btn btn-main sheen !min-h-16 w-full text-lg" onClick={() => start(UNNAMED, [])}>Почати тренування</button>
      <GymStatus />
      {tpl.length > 0 && <h2 className="h2 pt-3">За шаблоном</h2>}
      {tpl.map((t) => (
        <button key={t.id} type="button" className={row} onClick={() => start(t.name, t.exercise_ids)}>
          <span className="min-w-0"><span className="block font-semibold">{t.name}</span><span className="line-clamp-2 text-[14px] text-muted">{names(t.exercise_ids)}</span></span><Icon name="today" />
        </button>
      ))}
      {recent.length > 0 && <h2 className="h2 pt-3">Повторити минуле</h2>}
      {recent.filter((w) => w.exerciseIds.length).map((w) => (
        <button key={w.id} type="button" className={row} onClick={() => start(w.name, w.exerciseIds)}>
          <span className="min-w-0"><span className="block font-semibold">{w.name}, {day(w.started_at)}</span><span className="line-clamp-2 text-[14px] text-muted">{names(w.exerciseIds)}</span></span><Icon name="today" />
        </button>
      ))}
      {!tpl.length && <p className="px-1 pt-2 text-muted">Тренуєшся за програмою? <Link to="/more/templates" className="text-ink underline underline-offset-4">Створи шаблон</Link>, і вправи додаватимуться самі.</p>}
    </Page>
  )
}
