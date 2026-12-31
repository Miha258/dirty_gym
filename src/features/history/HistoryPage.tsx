import { useLiveQuery } from 'dexie-react-hooks'
import { useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router'
import { activeWorkout, countedWorkouts, removeWorkout, renameWorkout, reopenWorkout, saveTemplate, sessionsByExercise, workoutExercises, workouts, workoutSets } from '../../db/repo.ts'
import { effectiveLoad, records, sessionStats } from '../../domain/stats.ts'
import type { SetRow } from '../../domain/types.ts'
import { day, kg, plural } from '../../ui/format.ts'
import { Empty, Icon, Page, Sheet, useToast } from '../../ui/kit.tsx'
import { recordLabel, Tile } from '../progress/ProgressPage.tsx'
import { useExercises } from '../shared.tsx'
import { SetList } from '../today/ActiveWorkout.tsx'
import { SetEditor } from '../today/sheets.tsx'

export function HistoryPage() {
  const { get } = useExercises()
  const [limit, setLimit] = useState(30)
  const data = useLiveQuery(async () => {
    const all = await countedWorkouts()
    return { total: all.length, list: await Promise.all(all.slice(0, limit).map(async (w) => ({ ...w, sets: await workoutSets(w.id), ex: await workoutExercises(w.id) }))) }
  }, [limit])
  if (!data) return null
  return (
    <Page title="Історія">
      {!data.total && <Empty title="Тренувань ще немає">Запиши перший підхід, і тренування з’явиться тут.</Empty>}
      {data.list.map((w) => (
        <Link key={w.id} to={`/history/${w.id}`} className="card block active:brightness-95">
          <span className="flex items-baseline justify-between gap-3"><span className="font-semibold">{w.name}</span><span className="flex-none text-[14px] text-muted">{day(w.started_at)}</span></span>
          <span className="line-clamp-2 text-[14px] text-muted">{w.ex.map((e) => get(e.exercise_id).name).join(', ')}</span>
          <span className="mt-1 block text-[14px]">{plural(w.sets.filter((s) => !s.is_warmup).length, 'робочий підхід', 'робочі підходи', 'робочих підходів')}</span>
        </Link>
      ))}
      {data.total > limit && <button type="button" className="btn w-full" onClick={() => setLimit(limit + 30)}>Показати ще</button>}
    </Page>
  )
}

export function WorkoutPage() {
  const { id = '' } = useParams()
  const { get, ready } = useExercises()
  const navigate = useNavigate()
  const toast = useToast()
  const [edit, setEdit] = useState<SetRow | null>(null)
  const [naming, setNaming] = useState<string | null>(null)
  const data = useLiveQuery(async () => {
    const w = (await workouts()).find((x) => x.id === id)
    return { w, ex: await workoutExercises(id), sets: await workoutSets(id), sessions: await sessionsByExercise(), active: await activeWorkout() }
  }, [id])
  if (!data || !ready) return null
  const { w, ex, sets, sessions, active } = data
  if (!w) return <Page title="Тренування"><Empty title="Не знайдено">Це тренування видалено. <Link to="/history" className="text-ink underline">До історії</Link></Empty></Page>

  const work = sets.filter((s) => !s.is_warmup)
  const tonnage = work.reduce((a, s) => a + (effectiveLoad(s, get(s.exercise_id).loadType) ?? 0) * s.reps, 0)
  const recs = ex.flatMap((e) => records((sessions.get(e.exercise_id) ?? []).map((s) => sessionStats(s, get(e.exercise_id).loadType))).filter((r) => r.workoutId === id).map((r) => ({ e, r })))
  const minutes = w.finished_at ? Math.round((new Date(w.finished_at).getTime() - new Date(w.started_at).getTime()) / 60_000) : null
  return (
    <Page title={w.name} action={<Link to="/history" className="grid size-12 place-items-center text-muted" aria-label="До історії"><Icon name="close" /></Link>}>
      <p className="-mt-2 text-muted">{day(w.started_at, true)}{minutes === null ? ', ще триває' : `, ${minutes} хв`}</p>
      <div className="grid grid-cols-2 gap-3"><Tile label="Робочі підходи" value={String(work.length)} /><Tile label="Тоннаж" value={kg(Math.round(tonnage))} /></div>
      {recs.length > 0 && (
        <section className="card"><h2 className="h2">Нові рекорди</h2><ul className="mt-1 space-y-1">{recs.map(({ e, r }) => (
          <li key={e.id + r.kind} className="flex items-start gap-2"><span className="text-accent-text"><Icon name="star" size={20} /></span><span>{get(e.exercise_id).name}: {recordLabel(r)}</span></li>))}</ul></section>
      )}
      {ex.map((e) => (
        <section key={e.id}><h2 className="h2 mb-2 pt-2">{get(e.exercise_id).name}</h2>
          <SetList sets={sets.filter((s) => s.workout_exercise_id === e.id)} exercise={get(e.exercise_id)} onEdit={setEdit} /></section>
      ))}
      <div className="grid grid-cols-2 gap-2 pt-4">
        {(!active || active.id === id) && <button type="button" className="btn" onClick={async () => { if (!active) await reopenWorkout(id); navigate('/') }}>Продовжити</button>}
        <button type="button" className="btn" onClick={() => setNaming(w.name)}>Назва</button>
        <button type="button" className="btn" disabled={!ex.length} onClick={async () => { await saveTemplate({ name: w.name, exercise_ids: ex.map((e) => e.exercise_id) }); toast({ text: 'Шаблон створено' }) }}>У шаблон</button>
        <button type="button" className="btn btn-bad" onClick={async () => { if (confirm(`Видалити тренування за ${day(w.started_at)} з усіма підходами (${sets.length})?`)) { await removeWorkout(id); navigate('/history') } }}>Видалити</button>
      </div>
      {edit && <SetEditor set={edit} exercise={get(edit.exercise_id)} step={get(edit.exercise_id).step} onClose={() => setEdit(null)} />}
      {naming !== null && (
        <Sheet title="Назва тренування" onClose={() => setNaming(null)}>
          <form className="space-y-3" onSubmit={async (e) => { e.preventDefault(); await renameWorkout(id, naming); setNaming(null) }}>
            <input data-autofocus className="field" aria-label="Назва" maxLength={60} value={naming} onChange={(e) => setNaming(e.target.value)} />
            <button className="btn btn-main w-full" disabled={!naming.trim()}>Зберегти</button></form>
        </Sheet>
      )}
    </Page>
  )
}
