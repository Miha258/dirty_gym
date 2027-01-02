import { useState } from 'react'
import { removeSet, saveSettings, updateSet } from '../../db/repo.ts'
import type { Exercise, Plan, SetRow } from '../../domain/types.ts'
import type { VoiceAction } from '../../voice/parser.ts'
import { Icon, Sheet, Stepper } from '../../ui/kit.tsx'

const weightLabel = (e: Exercise) => (e.loadType === 'bodyweight' ? 'Додаткова вага, кг' : e.loadType === 'assisted' ? 'Підтримка, кг' : 'Вага, кг')
const signOf = (e: Exercise) => (e.loadType === 'bodyweight' ? '+' : e.loadType === 'assisted' ? '−' : undefined)
export { signOf, weightLabel }

type SetValues = Pick<SetRow, 'weight' | 'reps' | 'is_warmup'>
/** Без set це новий підхід: start підставляє значення, onAdd записує */
export function SetEditor({ set, start, exercise, step, onAdd, onClose }: { set?: SetRow; start?: Pick<SetRow, 'weight' | 'reps'>; exercise: Exercise; step: number; onAdd?: (v: SetValues) => Promise<unknown>; onClose: () => void }) {
  const [weight, setWeight] = useState<number | null>((set ?? start)?.weight ?? (exercise.loadType === 'external' ? null : 0))
  const [reps, setReps] = useState<number | null>((set ?? start)?.reps ?? 8)
  const [warmup, setWarmup] = useState(set?.is_warmup ?? false)
  const [busy, setBusy] = useState(false)
  const ok = weight !== null && reps !== null && reps >= 1
  return (
    <Sheet title={set ? 'Змінити підхід' : exercise.name} onClose={onClose}>
      <div className="space-y-4">
        <Stepper label={weightLabel(exercise)} prefix={signOf(exercise)} value={weight} onChange={setWeight} step={step} max={500} />
        <Stepper label="Повторення" value={reps} onChange={setReps} step={1} min={1} max={100} integer />
        <label className="flex min-h-12 items-center gap-3"><input type="checkbox" className="size-6 accent-[var(--accent)]" checked={warmup} onChange={(e) => setWarmup(e.target.checked)} />
          <span>Розминковий <span className="text-muted">(не впливає на поради й рекорди)</span></span></label>
        <div className="flex gap-2">
          {set && <button type="button" className="btn btn-bad flex-1" onClick={async () => { await removeSet(set.id); onClose() }}>Видалити</button>}
          <button type="button" className="btn btn-main flex-[2]" disabled={!ok || busy} onClick={async () => { setBusy(true); const v = { weight: weight!, reps: reps!, is_warmup: warmup }; await (set ? updateSet(set.id, v) : onAdd?.(v)); onClose() }}>{set ? 'Зберегти' : 'Додати підхід'}</button>
        </div>
      </div>
    </Sheet>
  )
}

export function PlanSheet({ exercise, plan, note, onClose, onRemove }: { exercise: Exercise; plan: Plan; note: string; onClose: () => void; onRemove?: () => void }) {
  const [p, setP] = useState<{ [K in keyof Plan]: number | null }>(plan)
  const [text, setText] = useState(note)
  const ok = !!p.sets && !!p.repMin && !!p.repMax && !!p.step && p.repMin <= p.repMax
  const set = (k: keyof Plan) => (v: number | null) => setP((o) => ({ ...o, [k]: v }))
  return (
    <Sheet title={exercise.name} onClose={onClose}>
      <div className="space-y-4">
        <div className="grid grid-cols-2 gap-x-4 gap-y-3">
          <Stepper label="Підходи" value={p.sets} onChange={set('sets')} step={1} min={1} max={10} integer />
          <Stepper label="Крок ваги, кг" value={p.step} onChange={set('step')} step={0.5} min={0.25} max={50} />
          <Stepper label="Повторень від" value={p.repMin} onChange={set('repMin')} step={1} min={1} max={100} integer />
          <Stepper label="Повторень до" value={p.repMax} onChange={set('repMax')} step={1} min={1} max={100} integer />
        </div>
        {p.repMin !== null && p.repMax !== null && p.repMin > p.repMax && <p className="text-bad">«Від» не може бути більшим за «до».</p>}
        <label className="block"><span className="mb-1 block text-muted">Нотатка: висота сидіння, хват, відчуття</span><textarea className="field" rows={2} maxLength={300} value={text} onChange={(e) => setText(e.target.value)} /></label>
        <button type="button" className="btn btn-main w-full" disabled={!ok} onClick={async () => { await saveSettings(exercise.id, p as Plan, text); onClose() }}>Зберегти</button>
        {onRemove && <button type="button" className="btn btn-bad w-full" onClick={onRemove}>Прибрати з тренування</button>}
      </div>
    </Sheet>
  )
}

/** Поле, у якому працює диктовка клавіатури: запасний шлях, коли розпізнавання браузера недоступне */
export function VoiceTextSheet({ message, onSubmit, onClose, onRetryMic }: { message: string; onSubmit: (text: string) => void; onClose: () => void; onRetryMic?: () => void }) {
  const [text, setText] = useState('')
  return (
    <Sheet title="Скажи або напиши" onClose={onClose}>
      <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); if (text.trim()) onSubmit(text) }}>
        <p className="text-muted">{message}</p>
        <input data-autofocus className="field" value={text} onChange={(e) => setText(e.target.value)} placeholder="82,5 на 8" aria-label="Підхід текстом" enterKeyHint="done" autoComplete="off" />
        <button className="btn btn-main w-full" disabled={!text.trim()}>Записати</button>
        {onRetryMic && <button type="button" className="btn w-full" onClick={onRetryMic}><Icon name="mic" />Спробувати мікрофон ще раз</button>}
      </form>
    </Sheet>
  )
}

export function ConfirmSheet({ text, action, exercise, step, onChangeExercise, onSave, onClose }: {
  text: string; action: Extract<VoiceAction, { kind: 'log' }>; exercise: Exercise; step: number; onChangeExercise: () => void
  onSave: (v: { weight: number; reps: number; count: number; warmup: boolean }) => void; onClose: () => void
}) {
  const [weight, setWeight] = useState<number | null>(action.weight)
  const [reps, setReps] = useState<number | null>(action.reps)
  const [count, setCount] = useState<number | null>(action.sets)
  return (
    <Sheet title="Правильно почув?" onClose={onClose}>
      <div className="space-y-4">
        <p className="text-muted">«{text.trim()}»</p>
        <button type="button" className="btn w-full !justify-between" onClick={onChangeExercise}><span>{exercise.name}</span><span className="text-[14px] font-normal text-muted">змінити</span></button>
        <ul className="text-warn">{action.issues.map((i) => <li key={i}>{i}</li>)}</ul>
        <Stepper label={weightLabel(exercise)} prefix={signOf(exercise)} value={weight} onChange={setWeight} step={step} max={500} />
        <div className="grid grid-cols-2 gap-4">
          <Stepper label="Повторення" value={reps} onChange={setReps} step={1} min={1} max={100} integer />
          <Stepper label="Підходи" value={count} onChange={setCount} step={1} min={1} max={10} integer />
        </div>
        <button type="button" className="btn btn-main w-full" disabled={weight === null || !reps || !count} onClick={() => onSave({ weight: weight!, reps: reps!, count: count!, warmup: action.warmup })}>Записати</button>
      </div>
    </Sheet>
  )
}
