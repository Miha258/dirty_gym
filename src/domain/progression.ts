import type { LoadType, Plan, Session } from './types.ts'

export type RecommendationKind = 'start' | 'return' | 'increase' | 'deload' | 'repeat'

export interface Recommendation {
  kind: RecommendationKind
  /** null лише для 'start' */
  weight: number | null
  /** Цільові повторення для кожного запланованого підходу */
  targets: number[]
  reason: string
}

const DAY = 86_400_000
export const BREAK_DAYS = 21
const STALL_SESSIONS = 3
const CUT = 0.1

const clean = (n: number) => Math.round(n * 100) / 100
const fmt = (n: number) => String(clean(n)).replace('.', ',')

/** Робоча вага: та, з якою зроблено найбільше підходів; за рівності важча. */
export function workingWeight(session: Session, loadType: LoadType): number | null {
  const counts = new Map<number, number>()
  for (const s of session.sets) if (!s.is_warmup) counts.set(s.weight, (counts.get(s.weight) ?? 0) + 1)
  const harder = (a: number, b: number) => (loadType === 'assisted' ? a < b : a > b)
  let best: number | null = null
  for (const [w, n] of counts) {
    const bestN = best === null ? 0 : counts.get(best)!
    if (best === null || n > bestN || (n === bestN && harder(w, best))) best = w
  }
  return best
}

const repsAt = (s: Session, w: number) => s.sets.filter((x) => !x.is_warmup && x.weight === w).map((x) => x.reps)
const sum = (a: number[]) => a.reduce((x, y) => x + y, 0)

/**
 * Зменшення навантаження на ~10%, цілим числом кроків від поточної ваги:
 * так порада завжди потрапляє на вагу, яку реально зібрати на цьому снаряді.
 */
function lighter(weight: number, step: number, loadType: LoadType, bodyweight: number | null): number {
  const base = loadType === 'external' ? weight : loadType === 'bodyweight' ? (bodyweight ?? 0) + weight : (bodyweight ?? 0) - weight
  const delta = Math.max(1, Math.round((base * CUT) / step)) * step
  if (loadType === 'assisted') return clean(weight + delta)
  if (loadType === 'bodyweight') return clean(Math.max(0, weight - delta))
  return weight > delta ? clean(weight - delta) : weight
}

/** sessions: від старих до нових, без поточного тренування */
export function recommend(sessions: Session[], plan: Plan, loadType: LoadType, now: Date): Recommendation {
  const { sets, repMin, repMax, step } = plan
  const fill = (reps: number) => Array<number>(sets).fill(reps)
  const history = sessions.filter((s) => s.sets.some((x) => !x.is_warmup))
  const last = history.at(-1)
  if (!last) {
    return { kind: 'start', weight: null, targets: fill(repMin), reason: `Історії ще немає. Підбери вагу, з якою зробиш ${repMin}–${repMax} повторень із запасом 1–2.` }
  }

  const weight = workingWeight(last, loadType)!
  const reps = repsAt(last, weight)
  const bodyweight = last.sets.findLast((s) => s.bodyweight !== null)?.bodyweight ?? null
  const cut = lighter(weight, step, loadType, bodyweight)
  // Нижче вже нікуди (чиста власна вага або найменша гантель): розвантажуємо повтореннями.
  const cutTargets = cut === weight ? fill(Math.max(1, Math.floor(Math.min(...reps) * 0.8))) : fill(repMin)

  const days = Math.floor((now.getTime() - new Date(last.date).getTime()) / DAY)
  if (days > BREAK_DAYS) {
    return { kind: 'return', weight: cut, targets: cutTargets, reason: `Перерва ${days} дн. Почни легше приблизно на 10% і за 1–2 тренування повернешся до своєї ваги.` }
  }

  if (reps.length >= sets && reps.every((r) => r >= repMax)) {
    if (loadType === 'assisted') {
      const next = clean(Math.max(0, weight - step))
      if (next !== weight) return { kind: 'increase', weight: next, targets: fill(repMin), reason: `Усі ${reps.length} підх. по ${repMax}+. Зменш підтримку до ${fmt(next)} кг.` }
      return { kind: 'repeat', weight, targets: fill(repMax), reason: 'Підтримка вже не потрібна. Переходь на варіант без гравітрона.' }
    }
    const next = clean(weight + step)
    return { kind: 'increase', weight: next, targets: fill(repMin), reason: `Минулого разу всі ${reps.length} підх. на верхній межі (${repMax}+). Час додати ${fmt(step)} кг і повернутися до ${repMin} повторень.` }
  }

  const recent = history.slice(-STALL_SESSIONS)
  if (recent.length === STALL_SESSIONS && recent.every((s) => workingWeight(s, loadType) === weight)) {
    const [first, ...rest] = recent.map((s) => sum(repsAt(s, weight)))
    if (Math.max(...rest) <= first) {
      return { kind: 'deload', weight: cut, targets: cutTargets, reason: `${STALL_SESSIONS} тренування поспіль без приросту повторень. Розвантаж на ~10% і набирай знову.` }
    }
  }

  const targets = Array.from({ length: sets }, (_, i) => Math.min(repMax, reps[i] ?? reps.at(-1)!))
  const grow = targets.findIndex((r) => r < repMax)
  if (grow >= 0) targets[grow] += 1
  const short = reps.length < sets && reps.every((r) => r >= repMax)
  return {
    kind: 'repeat',
    weight,
    targets,
    reason: short ? `Повторення вже на межі, але підходів було ${reps.length} із ${sets}. Зроби всі ${sets}, і можна додавати вагу.` : `Залиш вагу й додай повторення. Коли в усіх ${sets} підходах буде ${repMax}, додамо ${fmt(step)} кг.`,
  }
}
