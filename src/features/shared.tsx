import { useLiveQuery } from 'dexie-react-hooks'
import { useMemo, useState } from 'react'
import { useNavigate } from 'react-router'
import { addExercise, allExercises, sessionsByExercise } from '../db/repo.ts'
import { MUSCLES, type Exercise, type LoadType, type Muscle } from '../domain/types.ts'
import { matchExercise } from '../voice/parser.ts'
import { normalize } from '../voice/numbers-uk.ts'
import { parseNum } from '../ui/format.ts'
import { Icon, Segmented, Sheet } from '../ui/kit.tsx'

/** «Тіло» живе всередині «Прогресу»: у нижньому меню місце лише для шести вкладок */
export function ProgressTabs({ value }: { value: 'lifts' | 'body' }) {
  const go = useNavigate()
  return <Segmented label="Розділ прогресу" value={value} options={[['lifts', 'Силові'], ['body', 'Тіло']]} onChange={(v) => void go(v === 'body' ? '/body' : '/progress', { replace: true })} />
}

export function DirtTabs({ value }: { value: 'feed' | 'dumbbells' }) {
  const go = useNavigate()
  return <Segmented label="Розділ грязі" value={value} options={[['feed', 'Стрічка'], ['dumbbells', 'Грязнульки']]} onChange={(v) => void go(`/${v}`, { replace: true })} />
}

export function useExercises() {
  const list = useLiveQuery(allExercises)
  return useMemo(() => {
    const all = list ?? []
    const byId = new Map(all.map((e) => [e.id, e]))
    return {
      ready: !!list,
      list: all.filter((e) => !e.hidden),
      get: (id: string): Exercise => byId.get(id) ?? { id, name: 'Невідома вправа', aliases: [], muscle: 'core', loadType: 'external', step: 2.5 },
    }
  }, [list])
}

export const LOAD_TYPES = [['external', 'З вагою'], ['bodyweight', 'Власна вага'], ['assisted', 'З підтримкою']] as const satisfies readonly (readonly [LoadType, string])[]

export function ExercisePicker({ title = 'Додати вправу', initialQuery = '', onPick, onClose }: { title?: string; initialQuery?: string; onPick: (id: string) => void; onClose: () => void }) {
  const { list } = useExercises()
  const [query, setQuery] = useState(initialQuery)
  const [muscle, setMuscle] = useState<Muscle | null>(null)
  const [creating, setCreating] = useState(false)
  const recency = useLiveQuery(async () => new Map([...(await sessionsByExercise())].map(([id, s]) => [id, s.at(-1)!.date])))

  const shown = useMemo(() => {
    const q = normalize(query)
    const words = q.split(' ').filter(Boolean)
    const fuzzy = words.length ? matchExercise(words, { exercises: list, currentId: null, inWorkout: [] })?.id : undefined
    return list
      .filter((e) => (!muscle || e.muscle === muscle) && (!words.length || e.id === fuzzy || words.every((w) => [e.name, ...e.aliases].some((n) => normalize(n).includes(w)))))
      .sort((a, b) => (recency?.get(b.id) ?? '').localeCompare(recency?.get(a.id) ?? '') || a.name.localeCompare(b.name, 'uk'))
  }, [list, query, muscle, recency])

  if (creating) return <Sheet title="Нова вправа" onClose={onClose}><ExerciseForm initialName={query} onSaved={onPick} /></Sheet>
  return (
    <Sheet title={title} onClose={onClose}>
      <input data-autofocus className="field" type="search" placeholder="Назва вправи" aria-label="Пошук вправи" value={query} onChange={(e) => setQuery(e.target.value)} />
      <div className="no-scrollbar -mx-5 mt-3 flex gap-2 overflow-x-auto px-5">
        {(Object.keys(MUSCLES) as Muscle[]).map((m) => (
          <button key={m} type="button" className="chip !bg-raised aria-pressed:!bg-ink" aria-pressed={m === muscle} onClick={() => setMuscle(m === muscle ? null : m)}>{MUSCLES[m]}</button>
        ))}
      </div>
      <ul className="mt-2 min-h-[40dvh]">
        {shown.map((e) => (
          <li key={e.id} className="border-b border-line">
            <button type="button" className="flex min-h-14 w-full items-center justify-between gap-3 text-left" onClick={() => onPick(e.id)}>
              <span className="font-medium">{e.name}</span>
              <span className="flex-none text-[13px] text-muted">{recency?.has(e.id) ? 'нещодавно' : MUSCLES[e.muscle]}</span>
            </button>
          </li>
        ))}
        {!shown.length && <li className="py-6 text-center text-muted">Такої вправи ще немає.</li>}
      </ul>
      <button type="button" className="btn mt-3 w-full" onClick={() => setCreating(true)}><Icon name="plus" />Створити свою вправу</button>
    </Sheet>
  )
}

export function ExerciseForm({ initialName = '', onSaved }: { initialName?: string; onSaved: (id: string) => void }) {
  const [name, setName] = useState(initialName)
  const [muscle, setMuscle] = useState<Muscle>('chest')
  const [loadType, setLoadType] = useState<LoadType>('external')
  const [step, setStep] = useState('2,5')
  const stepNum = parseNum(step)
  return (
    <form className="space-y-4" onSubmit={async (e) => { e.preventDefault(); onSaved(await addExercise({ name, muscle, loadType, step: stepNum! })) }}>
      <label className="block"><span className="mb-1 block text-muted">Назва</span><input data-autofocus className="field" value={name} maxLength={60} onChange={(e) => setName(e.target.value)} /></label>
      <label className="block"><span className="mb-1 block text-muted">Група м’язів</span>
        <select className="field" value={muscle} onChange={(e) => setMuscle(e.target.value as Muscle)}>{Object.entries(MUSCLES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
      <Segmented label="Тип навантаження" value={loadType} options={LOAD_TYPES} onChange={setLoadType} />
      <label className="block"><span className="mb-1 block text-muted">Крок ваги, кг</span><input className="field" inputMode="decimal" value={step} onChange={(e) => setStep(e.target.value)} /></label>
      <button className="btn btn-main w-full" disabled={!name.trim() || !stepNum}>Створити вправу</button>
    </form>
  )
}
