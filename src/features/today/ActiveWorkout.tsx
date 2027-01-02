import { useLiveQuery } from 'dexie-react-hooks'
import { useEffect, useMemo, useRef, useState } from 'react'
import { db } from '../../db/db.ts'
import { addWorkoutExercise, bodyWeights, logSets, removeSet, removeWorkout, removeWorkoutExercise, sessionsByExercise, workoutExercises, workoutSets } from '../../db/repo.ts'
import { planFor } from '../../domain/catalog.ts'
import { recommend, type Recommendation } from '../../domain/progression.ts'
import { oneRepMax } from '../../domain/stats.ts'
import type { Exercise, Plan, Session, SetRow, WorkoutRow } from '../../domain/types.ts'
import { useSync } from '../../sync/service.ts'
import { isFallbackRemembered, listen, resetFallback, type VoiceFailure } from '../../voice/recognizer.ts'
import { parseBest, type VoiceAction, type VoiceContext } from '../../voice/parser.ts'
import { confetti } from '../../ui/confetti.ts'
import { day, loadLabel, setLabel } from '../../ui/format.ts'
import { Icon, Stepper, useToast, type IconName } from '../../ui/kit.tsx'
import { by } from '../../ui/look.ts'
import { setGym } from '../bros/bros.ts'
import { type Step, Tip } from '../../ui/tour.tsx'
import { GymDot, LeaveGym } from '../bros/alerts.tsx'
import { ExercisePicker, useExercises } from '../shared.tsx'
import { ConfirmSheet, PlanSheet, SetEditor, signOf, VoiceTextSheet, weightLabel } from './sheets.tsx'

type LogAction = Extract<VoiceAction, { kind: 'log' }>
type Open =
  | { name: 'pick'; query?: string }
  | { name: 'plan' }
  | { name: 'edit'; set: SetRow }
  | { name: 'text'; message: string; retry?: boolean }
  | { name: 'confirm'; text: string; action: LogAction }
  | { name: 'pickFor'; text: string; action: LogAction }
  | null

const FAILURES: Record<VoiceFailure, string> = {
  unsupported: 'Тут розпізнавання мови недоступне. Натисни мікрофон на клавіатурі й продиктуй підхід.',
  blocked: 'Тут розпізнавання мови недоступне. Натисни мікрофон на клавіатурі й продиктуй підхід.',
  denied: 'Немає доступу до мікрофона. Дозволь його в налаштуваннях або продиктуй через клавіатуру.',
  offline: 'Розпізнавання потребує інтернету. Напиши підхід або продиктуй через клавіатуру.',
  stalled: 'Мікрофон не відповів. Натисни мікрофон на клавіатурі й продиктуй підхід.',
  silence: 'Нічого не почув. Спробуй ще раз.',
}
const currentKey = 'current-exercise'

const LOG_TIPS: Step[] = [
  { at: 'log', title: 'Записуй підхід', text: 'Постав вагу й повторення та натисни «Записати підхід». Далі вони вже будуть підставлені.' },
  { at: 'mic', title: 'Або просто скажи', text: 'Натисни мікрофон і скажи: «80 на 10». Підхід запишеться сам.' },
]
const LEAVE_TIP: Step[] = [{ at: 'leave', title: 'Перший підхід є!', text: `Коли закінчиш, натисни тут. Тренування збережеться, а ${by('братва дізнається, скільки ти тренувався', 'сестри дізнаються, скільки ти тренувалась')}.` }]

export function ActiveWorkout({ workout }: { workout: WorkoutRow }) {
  const exercises = useExercises()
  const toast = useToast()
  const { lastSync } = useSync()
  const wes = useLiveQuery(() => workoutExercises(workout.id), [workout.id])
  const sets = useLiveQuery(() => workoutSets(workout.id), [workout.id])
  const settings = useLiveQuery(async () => new Map((await db.exercise_settings.toArray()).filter((s) => !s.deleted_at).map((s) => [s.id, s])))
  const hasBodyWeight = useLiveQuery(async () => (await bodyWeights()).length > 0)
  // Минулі тренування не змінюються під час поточного, тому не перечитуємо їх після кожного підходу
  const [history, setHistory] = useState<Map<string, Session[]> | null>(null)
  useEffect(() => void sessionsByExercise({ excludeWorkoutId: workout.id }).then(setHistory), [workout.id, lastSync])

  const [currentId, setCurrentId] = useState(() => localStorage.getItem(currentKey))
  const choose = (weId: string) => { localStorage.setItem(currentKey, weId); setCurrentId(weId) }
  const [open, setOpen] = useState<Open>(null)
  const [heard, setHeard] = useState<string | null>(null)
  const session = useRef<{ stop: () => void } | null>(null)
  useEffect(() => () => session.current?.stop(), [])

  const current = wes?.find((w) => w.id === currentId) ?? wes?.[0] ?? null
  const planOf = (id: string) => planFor(exercises.get(id), settings?.get(id))
  const setsOf = (weId: string) => (sets ?? []).filter((s) => s.workout_exercise_id === weId)

  if (!wes || !sets || !settings || !history || !exercises.ready) return null

  const voiceContext: VoiceContext = {
    exercises: exercises.list,
    currentId: current?.exercise_id ?? null,
    inWorkout: wes.map((w) => w.exercise_id),
    last: (id) => {
      const s = sets.filter((x) => x.exercise_id === id && !x.is_warmup).at(-1) ?? history.get(id)?.at(-1)?.sets.findLast((x) => !x.is_warmup)
      return s ? { weight: s.weight, reps: s.reps } : null
    },
  }

  async function record(exerciseId: string, v: { weight: number; reps: number; count: number; warmup: boolean }, announce: boolean) {
    const weId = await addWorkoutExercise(workout.id, exerciseId)
    const we = (await db.workout_exercises.get(weId))!
    const exercise = exercises.get(exerciseId)
    const ids = await logSets(we, exercise.loadType, v)
    choose(weId)
    navigator.vibrate?.(30)
    const best = Math.max(0, ...[...(history!.get(exerciseId) ?? []).flatMap((s) => s.sets), ...sets!.filter((s) => s.exercise_id === exerciseId)].flatMap((s) => (s.is_warmup ? [] : [oneRepMax(s.weight, s.reps) ?? 0])))
    // Рекорд лише проти минулих тренувань: у перший день рекордом був би кожен підхід
    const isRecord = exercise.loadType === 'external' && !v.warmup && !!history!.get(exerciseId)?.length && (oneRepMax(v.weight, v.reps) ?? 0) > best && best > 0
    if (isRecord) { confetti(); if (!announce) toast({ text: `Новий рекорд: ${exercise.name}` }) }
    if (announce) {
      toast({
        text: `${exercise.name}: ${v.count > 1 ? `${v.count} підх. ` : ''}${setLabel(v, exercise.loadType)}${v.warmup ? ', розминка' : ''}`,
        action: { label: 'Скасувати', run: () => ids.forEach((id) => void removeSet(id)) },
      })
    }
  }

  async function handleSpeech(alternatives: string[]) {
    const { text, action } = parseBest(alternatives, voiceContext)
    if (action.kind === 'log') {
      if (action.confident) return record(action.exerciseId, { ...action, count: action.sets }, true)
      return setOpen({ name: 'confirm', text, action })
    }
    if (action.kind === 'select') {
      if (!action.confident) return setOpen({ name: 'pick', query: text })
      choose(await addWorkoutExercise(workout.id, action.exerciseId))
      return toast({ text: exercises.get(action.exerciseId).name })
    }
    if (action.kind === 'repeat') {
      const last = current && setsOf(current.id).at(-1)
      if (!last) return toast({ text: 'У цій вправі ще немає підходу, щоб повторити', tone: 'bad' })
      return record(last.exercise_id, { weight: last.weight, reps: last.reps, count: 1, warmup: last.is_warmup }, true)
    }
    if (action.kind === 'undo') {
      const last = [...sets!].sort((a, b) => a.created_at.localeCompare(b.created_at) || a.position - b.position).at(-1)
      if (!last) return toast({ text: 'Немає що скасовувати', tone: 'bad' })
      await removeSet(last.id)
      const e = exercises.get(last.exercise_id)
      return toast({ text: `Видалено: ${e.name} ${setLabel(last, e.loadType)}` })
    }
    toast({ text: action.reason, tone: 'bad', action: { label: 'Написати', run: () => setOpen({ name: 'text', message: 'Наприклад: «жим лежачи 80 на 10».' }) } })
  }

  function startVoice() {
    if (session.current) { session.current.stop(); session.current = null; setHeard(null); return }
    if (isFallbackRemembered()) return setOpen({ name: 'text', message: FAILURES.unsupported, retry: true })
    setHeard('')
    const end = () => { session.current = null; setHeard(null) }
    session.current = listen({
      onListening: () => {},
      onInterim: setHeard,
      onResult: (alts) => { end(); void handleSpeech(alts) },
      onFailure: (why) => {
        end()
        if (why === 'silence') toast({ text: FAILURES.silence, tone: 'bad' })
        else setOpen({ name: 'text', message: FAILURES[why] })
      },
    })
  }

  const close = () => setOpen(null)
  const ex = current && exercises.get(current.exercise_id)
  const plan = current && planOf(current.exercise_id)
  const past = current ? (history.get(current.exercise_id) ?? []) : []
  const rec = ex && plan ? recommend(past, plan, ex.loadType, new Date()) : null
  const today = current ? setsOf(current.id) : []

  return (
    <main className="pt-safe mx-auto max-w-lg pb-[calc(292px+var(--safe-bottom))]">
      <header className="flex min-h-12 items-center justify-between gap-3 px-4">
        <div className="flex min-w-0 items-center"><GymDot /><h1 className="truncate text-[20px] font-bold">{workout.name}</h1></div>
        {sets.length > 0 && <LeaveGym workoutId={workout.id} />}
      </header>

      <nav aria-label="Вправи тренування" className="no-scrollbar flex gap-2 overflow-x-auto px-4 py-1">
        {wes.map((w) => {
          const done = setsOf(w.id).filter((s) => !s.is_warmup).length
          return <Chip key={w.id} active={w.id === current?.id} onClick={() => choose(w.id)}>{exercises.get(w.exercise_id).name} <span className="tabular-nums opacity-70">{done}/{planOf(w.exercise_id).sets}</span></Chip>
        })}
        <button type="button" className="chip flex items-center gap-1 !text-ink" onClick={() => setOpen({ name: 'pick' })}><Icon name="plus" size={18} />Вправа</button>
      </nav>

      {current && ex && plan && rec ? (
        <section className="space-y-3 px-4 pt-2" aria-label={ex.name}>
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0"><h2 className="h1">{ex.name}</h2><p className="text-muted">{plan.sets} × {plan.repMin === plan.repMax ? plan.repMin : `${plan.repMin}–${plan.repMax}`}</p></div>
            <button type="button" className="grid size-12 flex-none place-items-center text-muted" aria-label="Налаштувати вправу" onClick={() => setOpen({ name: 'plan' })}><Icon name="tune" /></button>
          </div>
          {settings.get(ex.id)?.note && <p className="rounded-xl bg-surface px-4 py-3">{settings.get(ex.id)!.note}</p>}
          <Advice rec={rec} exercise={ex} last={past.at(-1)} />
          {ex.loadType !== 'external' && !hasBodyWeight && <p className="text-[14px] text-muted">Запиши вагу тіла на вкладці «Тіло», щоб рахувати тоннаж і макс. вагу для цієї вправи.</p>}
          <SetList sets={today} exercise={ex} onEdit={(set) => setOpen({ name: 'edit', set })} />
        </section>
      ) : (
        <div className="px-4 pt-4"><div className="card py-8 text-center"><p className="h2">Обери першу вправу</p><p className="mt-1 text-muted">Або натисни мікрофон і скажи: «жим лежачи 80 на 10».</p>
          <button type="button" className="btn btn-main mt-4" onClick={() => setOpen({ name: 'pick' })}><Icon name="plus" />Додати вправу</button></div></div>
      )}

      {/* Почав випадково: підходів ще немає, тож губити нічого */}
      {!sets.length && <button type="button" className="mx-auto mt-2 block min-h-12 px-4 text-muted" onClick={() => { void removeWorkout(workout.id); void setGym(false) }}>Скасувати тренування</button>}

      <div className="fixed inset-x-0 bottom-[calc(60px+var(--safe-bottom))] z-10 border-t border-line bg-page">
        <div className="mx-auto max-w-lg px-3 pt-2 pb-3">
          {current && ex && plan && rec && (
            <Dock key={`${current.id}:${today.length}:${rec.weight}`} exercise={ex} plan={plan} rec={rec} sets={today} heard={heard} onMic={startVoice}
              onLog={(v) => record(ex.id, { ...v, count: 1 }, false)} />
          )}
          {!current && <div className="flex justify-end"><MicButton heard={heard} onMic={startVoice} wide /></div>}
        </div>
      </div>

      <Tip id="log" when={!!current && !open && heard === null && !sets.length} steps={LOG_TIPS} />
      <Tip id="leave" when={!open && heard === null && sets.length > 0} steps={LEAVE_TIP} />

      {open?.name === 'pick' && <ExercisePicker initialQuery={open.query} onClose={close} onPick={async (id) => { choose(await addWorkoutExercise(workout.id, id)); close() }} />}
      {open?.name === 'pickFor' && <ExercisePicker title="Яка це вправа?" onClose={close} onPick={(exerciseId) => setOpen({ name: 'confirm', text: open.text, action: { ...open.action, exerciseId, issues: [] } })} />}
      {open?.name === 'plan' && current && ex && plan && (
        <PlanSheet exercise={ex} plan={plan} note={settings.get(ex.id)?.note ?? ''} onClose={close}
          onRemove={async () => { if (!today.length || confirm(`Прибрати вправу разом із записаними підходами (${today.length})?`)) { await removeWorkoutExercise(current.id); close() } }} />
      )}
      {open?.name === 'edit' && ex && plan && <SetEditor set={open.set} exercise={ex} step={plan.step} onClose={close} />}
      {open?.name === 'text' && <VoiceTextSheet message={open.message} onClose={close} onSubmit={(t) => { close(); void handleSpeech([t]) }} onRetryMic={open.retry ? () => { resetFallback(); close(); startVoice() } : undefined} />}
      {open?.name === 'confirm' && (
        <ConfirmSheet text={open.text} action={open.action} exercise={exercises.get(open.action.exerciseId)} step={planOf(open.action.exerciseId).step} onClose={close}
          onChangeExercise={() => setOpen({ name: 'pickFor', text: open.text, action: open.action })}
          onSave={(v) => { close(); void record(open.action.exerciseId, v, true) }} />
      )}
    </main>
  )
}

function Chip({ active, onClick, children }: { active: boolean; onClick: () => void; children: React.ReactNode }) {
  const ref = useRef<HTMLButtonElement>(null)
  useEffect(() => { if (active) ref.current?.scrollIntoView({ block: 'nearest', inline: 'center' }) }, [active])
  return <button ref={ref} type="button" className="chip" aria-current={active} onClick={onClick}>{children}</button>
}

const ADVICE: Record<Recommendation['kind'], { icon: IconName; tone: string; title: string }> = {
  start: { icon: 'today', tone: 'text-muted', title: 'Перше тренування' },
  increase: { icon: 'up', tone: 'text-good', title: 'Додай вагу' },
  repeat: { icon: 'same', tone: 'text-muted', title: 'Та сама вага' },
  deload: { icon: 'down', tone: 'text-warn', title: 'Розвантаження' },
  return: { icon: 'down', tone: 'text-warn', title: 'Після перерви' },
}
function Advice({ rec, exercise, last }: { rec: Recommendation; exercise: Exercise; last?: Session }) {
  const a = ADVICE[rec.kind]
  const title = rec.kind === 'increase' && exercise.loadType === 'assisted' ? 'Менше підтримки' : a.title
  return (
    <div className="card !py-3">
      <details open={rec.kind === 'start'}>
        <summary className="flex min-h-8 cursor-pointer list-none items-center gap-2 [&::-webkit-details-marker]:hidden">
          <span className={a.tone}><Icon name={a.icon} size={20} /></span>
          <span className="font-semibold">{title}{rec.weight !== null && <>: <span className="tabular-nums">{loadLabel(rec.weight, exercise.loadType)}{rec.weight > 0 || exercise.loadType === 'external' ? ' кг' : ''} × {rec.targets[0]}</span></>}</span>
          <span className="ml-auto text-[14px] text-muted underline underline-offset-4">чому?</span>
        </summary>
        <p className="pt-2 text-muted">{rec.reason}</p>
      </details>
      {last && <p className="mt-1 text-[15px] text-muted">{day(last.date)}: <span className="tabular-nums">{last.sets.filter((s) => !s.is_warmup).map((s) => setLabel(s, exercise.loadType)).join(', ')}</span></p>}
    </div>
  )
}

/** past: в історії галочка нічого не каже, бо записане все; натомість підписуємо, що це підхід і його можна змінити */
export function SetList({ sets, exercise, onEdit, past }: { sets: SetRow[]; exercise: Exercise; onEdit: (s: SetRow) => void; past?: boolean }) {
  let n = 0
  return (
    <ol className={past ? '' : 'card overflow-hidden !p-0 empty:hidden'} aria-label="Записані підходи">
      {sets.map((s) => (
        <li key={s.id} className={`${Date.now() - Date.parse(s.created_at) < 1500 ? 'set-row ' : ''}border-b border-line last:border-0`}>
          <button type="button" className="flex min-h-14 w-full items-center gap-4 px-4 text-left" onClick={() => onEdit(s)} aria-label={`Підхід ${setLabel(s, exercise.loadType)}, змінити`}>
            <span className={`${past ? 'w-20' : 'w-5'} flex-none text-muted tabular-nums`}>{s.is_warmup ? 'р' : ++n}{past && !s.is_warmup && ' підхід'}</span>
            <span className={`text-[20px] font-semibold tabular-nums ${s.is_warmup ? 'text-muted' : ''}`}>{setLabel(s, exercise.loadType)}</span>
            {s.is_warmup && <span className="text-muted">розминка</span>}
            {past ? <span className="ml-auto text-[14px] text-muted">змінити</span> : <span className="set-check ml-auto text-good"><Icon name="check" size={20} /></span>}
          </button>
        </li>
      ))}
    </ol>
  )
}

function MicButton({ heard, onMic, wide }: { heard: string | null; onMic: () => void; wide?: boolean }) {
  const on = heard !== null
  return (
    <button type="button" data-tour="mic" onClick={onMic} aria-label={on ? 'Зупинити запис голосом' : 'Записати голосом'} aria-pressed={on}
      className={`btn !min-h-16 ${wide ? 'w-full' : '!w-20 flex-none'} ${on ? 'btn-main listening' : ''}`}><Icon name="mic" size={28} />{wide && (on ? heard || 'Слухаю…' : 'Записати голосом')}</button>
  )
}

function Dock({ exercise, plan, rec, sets, heard, onMic, onLog }: { exercise: Exercise; plan: Plan; rec: Recommendation; sets: SetRow[]; heard: string | null; onMic: () => void; onLog: (v: { weight: number; reps: number; warmup: boolean }) => Promise<void> }) {
  const initial = useMemo(() => {
    const work = sets.filter((s) => !s.is_warmup)
    const prev = work.at(-1)
    if (!prev) return { weight: rec.weight ?? (exercise.loadType === 'bodyweight' ? 0 : null), reps: rec.targets[0] }
    const target = rec.kind === 'repeat' && prev.weight === rec.weight ? rec.targets[work.length] : undefined
    return { weight: prev.weight, reps: target ?? prev.reps }
  }, [])
  const [weight, setWeight] = useState<number | null>(initial.weight)
  const [reps, setReps] = useState<number | null>(initial.reps)
  const [warmup, setWarmup] = useState(false)
  const [busy, setBusy] = useState(false)
  const ok = weight !== null && !!reps && !busy
  return (
    <>
      <div className="flex min-h-11 items-center justify-between">
        {heard !== null ? <p role="status" className="truncate text-lg font-medium">{heard || 'Слухаю…'}</p> : (
          <button type="button" aria-pressed={warmup} onClick={() => setWarmup(!warmup)} className="flex min-h-11 items-center gap-2 pr-3 text-muted aria-pressed:text-accent-text">
            <span className={`grid size-5 place-items-center rounded border-2 border-current`}>{warmup && <Icon name="check" size={16} />}</span>Розминковий</button>
        )}
      </div>
      <div data-tour="log" className="grid grid-cols-[1.25fr_1fr] gap-3">
        <Stepper label={weightLabel(exercise)} prefix={signOf(exercise)} value={weight} onChange={setWeight} step={plan.step} max={500} />
        <Stepper label="Повторення" value={reps} onChange={setReps} step={1} min={1} max={100} integer />
      </div>
      <div className="mt-2 flex gap-2">
        <button type="button" className="btn btn-main !min-h-16 flex-1 text-[18px]" disabled={!ok} onClick={async () => { setBusy(true); try { await onLog({ weight: weight!, reps: reps!, warmup }) } finally { setBusy(false) } }}>
          {weight === null ? 'Вкажи вагу' : warmup ? 'Записати розминку' : 'Записати підхід'}</button>
        <MicButton heard={heard} onMic={onMic} />
      </div>
    </>
  )
}
