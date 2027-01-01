import { useLiveQuery } from 'dexie-react-hooks'
import { useState } from 'react'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router'
import { activeWorkout, countedWorkouts, removeWorkout, renameWorkout, reopenWorkout, saveTemplate, sessionsByExercise, workoutExercises, workoutMinutes, workouts, workoutSets } from '../../db/repo.ts'
import { entry, type Group, groupKey, groupWorkouts, workoutTitle } from '../../domain/groups.ts'
import { effectiveLoad, records, sessionStats } from '../../domain/stats.ts'
import type { SetRow } from '../../domain/types.ts'
import { day, kg, plural, setLabel } from '../../ui/format.ts'
import { Empty, Icon, Page, Sheet, useToast } from '../../ui/kit.tsx'
import { recordLabel, Tile } from '../progress/ProgressPage.tsx'
import { useExercises } from '../shared.tsx'
import { Calendar } from './Calendar.tsx'
import { SetList } from '../today/ActiveWorkout.tsx'
import { SetEditor } from '../today/sheets.tsx'

const PAGE = 30
const doneSets = (n: number) => plural(n, 'робочий підхід', 'робочі підходи', 'робочих підходів')
const groupLink = (key: string) => `/history?${new URLSearchParams({ t: key })}`

/** Усі тренування, зібрані за назвою. null, поки завантажується. */
function useGroups(): Group[] | null {
  const { get, ready } = useExercises()
  return useLiveQuery(async () => {
    if (!ready) return null
    return groupWorkouts(await Promise.all((await countedWorkouts()).map(async (w) => {
      const [ex, sets] = await Promise.all([workoutExercises(w.id), workoutSets(w.id)])
      return entry(w, ex.map((e) => get(e.exercise_id)), sets)
    })))
  }, [ready, get]) ?? null
}

/** Одна картка на тренування програми; дотик відкриває всі його дати */
export function HistoryPage() {
  const groups = useGroups()
  const key = useSearchParams()[0].get('t')
  if (!groups) return null
  const open = groups.find((g) => g.key === key)
  if (open) return <GroupPage key={open.key} group={open} />
  return (
    <Page title="Історія">
      <Calendar groups={groups} />
      {!groups.length && <Empty title="Тренувань ще немає">Запиши перший підхід, і тренування з’явиться тут.</Empty>}
      {groups.map(({ key, title, entries: [last, ...older] }) => (
        <Link key={key} to={older.length ? groupLink(key) : `/history/${last.workout.id}`} className="card block active:brightness-95">
          <span className="flex items-baseline justify-between gap-3"><span className="min-w-0 font-semibold break-words">{title}</span><span className="flex-none text-[14px] text-muted">{day(last.workout.started_at)}</span></span>
          <span className="line-clamp-2 text-[14px] text-muted">{last.exercises.map((e) => e.exercise.name).join(', ')}</span>
          {older.length ? (
            <span className="mt-2 flex items-center gap-2 border-t border-line pt-2 text-[14px]">
              <span className="min-w-0 flex-1"><span className="font-semibold">{plural(older.length + 1, 'тренування', 'тренування', 'тренувань')}</span><span className="block truncate text-muted">Раніше: {older.slice(0, 2).map((e) => day(e.workout.started_at)).join(', ')}{older.length > 2 && ` і ще ${older.length - 2}`}</span></span>
              <span className="-rotate-90 text-muted"><Icon name="chevron" size={20} /></span>
            </span>
          ) : <span className="mt-1 block text-[14px]">{doneSets(last.sets)}</span>}
        </Link>
      ))}
    </Page>
  )
}

/** Історія одного тренування: що зроблено кожного разу і скільки піднято порівняно з попереднім */
function GroupPage({ group: { title, entries } }: { group: Group }) {
  const [limit, setLimit] = useState(PAGE)
  return (
    <Page title={title} action={<Link to="/history" className="grid size-12 flex-none place-items-center text-muted" aria-label="До історії"><Icon name="close" /></Link>}>
      <p className="-mt-2 text-muted">{plural(entries.length, 'тренування', 'тренування', 'тренувань')}, від нових до старих</p>
      {entries.slice(0, limit).map((e, i) => {
        const before = entries[i + 1]
        const diff = before && e.tonnage && before.tonnage ? Math.round(e.tonnage - before.tonnage) : null
        return (
          <Link key={e.workout.id} to={`/history/${e.workout.id}`} className="card block active:brightness-95">
            <span className="flex items-baseline justify-between gap-3"><span className="font-semibold first-letter:uppercase">{day(e.workout.started_at, true)}</span>{e.tonnage > 0 && <span className="flex-none font-semibold tabular-nums">{kg(Math.round(e.tonnage))}</span>}</span>
            <span className="flex items-baseline justify-between gap-3 text-[14px] text-muted"><span>{doneSets(e.sets)}</span>
              {diff !== null && <span className={`flex-none ${diff > 0 ? 'text-good' : ''}`}>{diff > 0 ? `+${kg(diff)} до минулого` : diff < 0 ? `−${kg(-diff)} до минулого` : 'як минулого разу'}</span>}</span>
            <span className="mt-2 block space-y-1 border-t border-line pt-2 text-[14px]">{e.exercises.filter((x) => x.best).map(({ exercise, best }) => (
              <span key={exercise.id} className="flex justify-between gap-3"><span className="min-w-0 flex-1 text-muted">{exercise.name}</span><span className="flex-none tabular-nums">{setLabel(best!, exercise.loadType)}</span></span>))}</span>
          </Link>
        )
      })}
      {entries.length > limit && <button type="button" className="btn w-full" onClick={() => setLimit(limit + PAGE)}>Показати ще</button>}
    </Page>
  )
}

export function WorkoutPage() {
  const { id = '' } = useParams()
  const { get, ready } = useExercises()
  const navigate = useNavigate()
  const toast = useToast()
  const groups = useGroups()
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
  const minutes = workoutMinutes(w)
  const title = workoutTitle(w.name, ex.map((e) => get(e.exercise_id).muscle))
  // Хрестик веде туди, звідки тренування видно серед таких самих
  const group = groups?.find((g) => g.key === groupKey(title))
  const back = group && group.entries.length > 1 ? groupLink(group.key) : '/history'
  return (
    <Page title={title} action={<Link to={back} className="grid size-12 place-items-center text-muted" aria-label="До історії"><Icon name="close" /></Link>}>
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
        <button type="button" className="btn" onClick={() => setNaming(title)}>Назва</button>
        <button type="button" className="btn" disabled={!ex.length} onClick={async () => { await saveTemplate({ name: title, exercise_ids: ex.map((e) => e.exercise_id) }); toast({ text: 'Шаблон створено' }) }}>У шаблон</button>
        <button type="button" className="btn btn-bad" onClick={async () => { if (confirm(`Видалити тренування за ${day(w.started_at)} з усіма підходами (${sets.length})?`)) { await removeWorkout(id); navigate(back) } }}>Видалити</button>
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
