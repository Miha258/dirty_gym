import { useLiveQuery } from 'dexie-react-hooks'
import { useState } from 'react'
import { Link, useLocation, useNavigate, useParams, useSearchParams } from 'react-router'
import { countedWorkouts, logPastSet, removeSet, removeWorkout, removeWorkoutExercise, renameWorkout, saveTemplate, sessionsByExercise, workoutExercises, workoutMinutes, workouts, workoutSets } from '../../db/repo.ts'
import { type Preset, PRESETS, presetStart } from '../../domain/calendar.ts'
import { sessionsByDay, setRuns, trainingDays, UNNAMED } from '../../domain/days.ts'
import { dateKey, effectiveLoad, records, sessionStats } from '../../domain/stats.ts'
import type { Exercise, SetRow } from '../../domain/types.ts'
import { day, kg, loadLabel, plural, setLabel } from '../../ui/format.ts'
import { Empty, Icon, Page, Sheet, useToast } from '../../ui/kit.tsx'
import { recordLabel, Tile } from '../progress/ProgressPage.tsx'
import { ExercisePicker, useExercises } from '../shared.tsx'
import { Calendar, type Range } from './Calendar.tsx'
import { SetList } from '../today/ActiveWorkout.tsx'
import { SetEditor } from '../today/sheets.tsx'

const PAGE = 30
const doneSets = (n: number) => plural(n, 'робочий підхід', 'робочі підходи', 'робочих підходів')
const isDay = (s: string | null): s is string => !!s && /^\d{4}-\d\d-\d\d$/.test(s)

/** Тренування за датами. Проміжок живе в адресі, тому після повернення з тренування він той самий. */
export function HistoryPage() {
  const { get, ready } = useExercises()
  const [params, setParams] = useSearchParams()
  const [limit, setLimit] = useState(PAGE)
  const days = useLiveQuery(async () => {
    if (!ready) return null
    return trainingDays(await Promise.all((await countedWorkouts()).map(async (workout) => {
      const [ex, sets] = await Promise.all([workoutExercises(workout.id), workoutSets(workout.id)])
      return { workout, exercises: ex.map((e) => get(e.exercise_id)), sets }
    })))
  }, [ready, get])
  if (!days) return null
  const [a, b, p] = [params.get('from'), params.get('to'), params.get('p')]
  const custom = isDay(a) && isDay(b)
  const preset: Preset = p && Object.hasOwn(PRESETS, p) ? (p as Preset) : 'month'
  const range: Range = custom ? { from: a, to: b } : { from: presetStart(preset), to: null }
  const shown = days.filter((d) => (!range.from || d.key >= range.from) && (!range.to || d.key <= range.to))
  const choose = (next: Record<string, string>) => { setLimit(PAGE); setParams(next, { replace: true }) }
  return (
    <Page title="Історія">
      <div role="group" aria-label="Проміжок" className="no-scrollbar -mx-4 flex gap-1 overflow-x-auto px-4">{(Object.keys(PRESETS) as Preset[]).map((k) => (
        <button key={k} type="button" className="chip flex-auto !px-2 text-[14px]" aria-pressed={!custom && k === preset} onClick={() => choose(k === 'month' ? {} : { p: k })}>{PRESETS[k]}</button>))}</div>
      <Calendar days={days} shown={shown} range={range} custom={custom} preset={preset} onRange={(r) => choose(r ? { from: r.from, to: r.to } : {})} />
      {!days.length && <Empty title="Тренувань ще немає">Запиши перший підхід, і тренування з’явиться тут.</Empty>}
      {shown.slice(0, limit).map((d) => (
        <Link key={d.key} to={`/history/${d.workouts[0].id}`} state={{ back: `/history?${params}` }} className="card block active:brightness-95">
          <span className="flex items-baseline justify-between gap-3"><span className="font-semibold first-letter:uppercase">{day(d.key, true)}</span>{d.tonnage > 0 && <span className="flex-none font-semibold tabular-nums">{kg(Math.round(d.tonnage))}</span>}</span>
          <span className="block text-[14px] text-muted">{doneSets(d.sets)}</span>
          {d.exercises.some((x) => x.best) && <span className="mt-2 block space-y-1 border-t border-line pt-2 text-[14px]">{d.exercises.filter((x) => x.best).map(({ exercise, best }) => (
            <span key={exercise.id} className="flex justify-between gap-3"><span className="min-w-0 flex-1 text-muted">{exercise.name}</span><span className="flex-none tabular-nums">{setLabel(best!, exercise.loadType)}</span></span>))}</span>}
        </Link>
      ))}
      {shown.length > limit && <button type="button" className="btn w-full" onClick={() => setLimit(limit + PAGE)}>Показати ще</button>}
    </Page>
  )
}

/** Усе, що записано того дня: кілька записів з однієї дати показуємо разом */
export function WorkoutPage() {
  const { id = '' } = useParams()
  const { get, ready } = useExercises()
  const navigate = useNavigate()
  const toast = useToast()
  const back = (useLocation().state as { back?: string } | null)?.back ?? '/history'
  const [edit, setEdit] = useState<SetRow | null>(null)
  const [adding, setAdding] = useState<string | null>(null)
  const [picking, setPicking] = useState(false)
  const [editing, setEditing] = useState(false)
  const [opened, setOpened] = useState<string[]>([])
  const [naming, setNaming] = useState<string | null>(null)
  const data = useLiveQuery(async () => {
    const all = (await workouts()).reverse()
    const w = all.find((x) => x.id === id)
    const same = w ? all.filter((x) => dateKey(new Date(x.started_at)) === dateKey(new Date(w.started_at))) : []
    const [ex, sets] = [await Promise.all(same.map((x) => workoutExercises(x.id))), await Promise.all(same.map((x) => workoutSets(x.id)))]
    return { w, same, ex: ex.flat(), sets: sets.flat(), sessions: await sessionsByExercise() }
  }, [id])
  if (!data || !ready) return null
  const { w, same, ex, sets, sessions } = data
  if (!w) return <Page title="Тренування"><Empty title="Не знайдено">Це тренування видалено. <Link to="/history" className="text-ink underline">До історії</Link></Empty></Page>

  const work = sets.filter((s) => !s.is_warmup)
  const tonnage = work.reduce((a, s) => a + (effectiveLoad(s, get(s.exercise_id).loadType) ?? 0) * s.reps, 0)
  const exerciseIds = [...new Set(ex.map((e) => e.exercise_id))]
  const recs = exerciseIds.flatMap((e) => records(sessionsByDay(sessions.get(e) ?? []).map((s) => sessionStats(s, get(e).loadType))).filter((r) => same.some((x) => x.id === r.workoutId)).map((r) => ({ e, r })))
  const open = same.some((x) => !x.finished_at)
  const minutes = same.reduce((a, x) => a + (workoutMinutes(x) ?? 0), 0)
  const names = [...new Set(same.map((x) => x.name.trim()))].filter((n) => n && n !== UNNAMED)
  const edited = (on: boolean) => { setEditing(on); setOpened([]); scrollTo({ top: 0 }) }
  const repeat = async (e: Exercise, s: SetRow) => {
    const ids = await logPastSet(same, e.id, e.loadType, { weight: s.weight, reps: s.reps, warmup: s.is_warmup })
    navigator.vibrate?.(30)
    toast({ text: `${e.name}: додано ${setLabel(s, e.loadType)}`, action: { label: 'Скасувати', run: () => ids.forEach((x) => void removeSet(x)) } })
  }
  return (
    <Page title={day(w.started_at, true).replace(/^./, (c) => c.toUpperCase())} action={<Link to={back} className="grid size-12 place-items-center text-muted" aria-label="До історії"><Icon name="close" /></Link>}>
      <p className="-mt-2 text-muted">{[...names, open ? 'ще триває' : `${minutes} хв`].join(' · ')}</p>
      <div className="grid grid-cols-2 gap-3"><Tile label="Робочі підходи" value={String(work.length)} /><Tile label="Тоннаж" value={kg(Math.round(tonnage))} /></div>
      {recs.length > 0 && (
        <section className="card"><h2 className="h2">Нові рекорди</h2><ul className="mt-1 space-y-1">{recs.map(({ e, r }) => (
          <li key={e + r.kind} className="flex items-start gap-2"><span className="text-accent-text"><Icon name="star" size={20} /></span><span>{get(e).name}: {recordLabel(r)}</span></li>))}</ul></section>
      )}
      {exerciseIds.map((x) => {
        const [e, list] = [get(x), sets.filter((s) => s.exercise_id === x)]
        const again = list.findLast((s) => !s.is_warmup) ?? list.at(-1)
        return (
          <section key={x} aria-label={e.name}>
            <div className="flex items-center justify-between gap-3 pt-2 pb-2"><h2 className="h2 min-w-0">{e.name}</h2>
              {editing && <button type="button" className="-my-2 min-h-11 flex-none text-bad" aria-label={`Прибрати: ${e.name}`} onClick={async () => { if (!list.length || confirm(`Прибрати «${e.name}» разом із підходами (${list.length})?`)) for (const y of ex) if (y.exercise_id === x) await removeWorkoutExercise(y.id) }}>Прибрати</button>}</div>
            <div className="card overflow-hidden !p-0">
              {editing || opened.includes(x) ? <SetList past sets={list} exercise={e} onEdit={setEdit} /> : <SetRuns sets={list} exercise={e} onOpen={() => setOpened([...opened, x])} />}
              <button type="button" className={`flex min-h-12 w-full items-center gap-2 px-4 text-left font-semibold text-accent-text ${list.length ? 'border-t border-line' : ''}`} onClick={() => (again ? void repeat(e, again) : setAdding(x))}>
                <Icon name="plus" size={20} />{again ? <span>Ще підхід <span className="tabular-nums">{setLabel(again, e.loadType)}</span></span> : 'Додати підхід'}</button>
            </div>
          </section>
        )
      })}
      {editing ? (
        <div className="grid grid-cols-2 gap-2 pt-4">
          <button type="button" className="btn" onClick={() => setPicking(true)}><Icon name="plus" />Вправа</button>
          <button type="button" className="btn btn-main" onClick={() => edited(false)}>Готово</button>
        </div>
      ) : <div className="grid grid-cols-2 gap-2 pt-4">
        <button type="button" className="btn" onClick={() => edited(true)}>Редагувати</button>
        {same.length === 1 && <button type="button" className="btn" onClick={() => setNaming(w.name)}>Назва</button>}
        <button type="button" className="btn" disabled={!ex.length} onClick={async () => { await saveTemplate({ name: names.join(' + ').slice(0, 60) || UNNAMED, exercise_ids: exerciseIds }); toast({ text: 'Шаблон створено' }) }}>У шаблон</button>
        <button type="button" className="btn btn-bad" onClick={async () => { if (confirm(`Видалити все тренування за ${day(w.started_at)} з усіма підходами (${sets.length})?`)) { for (const x of same) await removeWorkout(x.id); navigate(back) } }}>Видалити</button>
      </div>}
      {picking && <ExercisePicker onClose={() => setPicking(false)} onPick={(x) => { setPicking(false); setAdding(x) }} />}
      {adding && <SetEditor key={adding} exercise={get(adding)} step={get(adding).step} start={(sessions.get(adding) ?? []).flatMap((s) => s.sets).findLast((s) => !s.is_warmup)} onClose={() => setAdding(null)}
        onAdd={(v) => logPastSet(same, adding, get(adding).loadType, { weight: v.weight, reps: v.reps, warmup: v.is_warmup })} />}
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

/** «3 підходи × 8 повторень — 25 кг». Дотик показує кожен підхід окремо, щоб його виправити. */
function SetRuns({ sets, exercise, onOpen }: { sets: SetRow[]; exercise: Exercise; onOpen: () => void }) {
  return (
    <ul aria-label="Підходи">{setRuns(sets).map(({ set, count }) => (
      <li key={set.id} className="border-b border-line last:border-0">
        <button type="button" className={`flex min-h-14 w-full items-center justify-between gap-3 px-4 text-left ${set.is_warmup ? 'text-muted' : ''}`} onClick={onOpen}>
          <span className="min-w-0">{plural(count, 'підхід', 'підходи', 'підходів')} × {plural(set.reps, 'повторення', 'повторення', 'повторень')}{set.is_warmup && ', розминка'}</span>
          <span className="flex-none text-[20px] font-semibold tabular-nums">{loadLabel(set.weight, exercise.loadType)}{(set.weight > 0 || exercise.loadType === 'external') && '\u00a0кг'}</span>
        </button>
      </li>))}</ul>
  )
}
