import type { Exercise } from '../domain/types.ts'
import { isNum, normalize, tokenize, type Token } from './numbers-uk.ts'

export interface VoiceContext {
  exercises: Exercise[]
  currentId: string | null
  /** Вправи поточного тренування: за схожих назв мають перевагу */
  inWorkout: string[]
  /** Остання робоча вага та повторення вправи (сьогодні, інакше з минулого разу) */
  last: (exerciseId: string) => { weight: number; reps: number } | null
}

export type VoiceAction =
  | { kind: 'log'; exerciseId: string; weight: number; reps: number; sets: number; warmup: boolean; confident: boolean; issues: string[] }
  | { kind: 'repeat' }
  | { kind: 'undo' }
  | { kind: 'select'; exerciseId: string; confident: boolean }
  | { kind: 'unknown'; reason: string }

const UNDO = /^(ой |ні |стоп )?(скасуй|скасувати|скасуємо|відміни|відмінити|відміна|(видали|прибери|зітри)( останн\S+)?( підхід)?$)/
const REPEAT = /(^|\s)(ще (один|раз|підхід)|(і )?(такий|така) (самий|сама|саме|же|ж)|так само|(те|теж) сам\S*|повтори|повторити)(?=\s|$)/g
const WARMUP = /(^|\s)розмин\S*/g

const REPS = /^(раз|рази|разів|разики|повтор\S*|повторен\S*)$/
const SETS = /^(підхід\S*|підход\S*|сет\S*|серії|серій|серія)$/
const KG = /^(кг|кіло|кілограм\S*|кілл?о\S*)$/
const WEIGHT = /^(вага|вагою|ваги|вагу)$/
const ASSIST = /^(підтримк\S*|допомог\S*)$/
const NOISE = new Set('на по з із зі в у і та а до від за це запиши записати додай зроби зробив зробила зроблено було є був підходи будь ласка кожен кожний без власна власною тіла додатковою додаткова ну так отже зараз сьогодні мінус плюс'.split(' '))
const ASSISTED: Record<string, string> = { 'pull-up': 'assisted-pull-up', 'chin-up': 'assisted-pull-up', dips: 'assisted-dips' }
const isKeyword = (w: string) => REPS.test(w) || SETS.test(w) || KG.test(w) || WEIGHT.test(w) || ASSIST.test(w) || NOISE.has(w)

function levenshtein(a: string, b: string): number {
  let row = Array.from({ length: b.length + 1 }, (_, i) => i)
  for (let i = 1; i <= a.length; i++) {
    const next = [i]
    for (let j = 1; j <= b.length; j++) next[j] = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1))
    row = next
  }
  return row[b.length]
}

/** 0..1; спільна основа важливіша за закінчення: «присідань» ≈ «присідання» */
export function wordSimilarity(a: string, b: string): number {
  if (a === b) return 1
  const max = Math.max(a.length, b.length)
  let p = 0
  while (p < a.length && p < b.length && a[p] === b[p]) p++
  if (p >= 4 && p / max >= 0.6) return 0.95
  if (Math.min(a.length, b.length) < 4) return 0
  const ratio = 1 - levenshtein(a, b) / max
  return ratio >= 0.72 ? ratio : 0
}

const contentWords = (s: string) => normalize(s).split(' ').filter((w) => w.length > 1 && !NOISE.has(w))

function similarity(query: string[], alias: string[]): number {
  const best = (w: string, other: string[]) => Math.max(0, ...other.map((o) => wordSimilarity(w, o)))
  const q = query.reduce((s, w) => s + best(w, alias), 0)
  const a = alias.reduce((s, w) => s + best(w, query), 0)
  return (q + a) / (query.length + alias.length)
}

export function matchExercise(words: string[], ctx: Pick<VoiceContext, 'exercises' | 'currentId' | 'inWorkout'>): { id: string; confident: boolean } | null {
  const query = words.filter((w) => w.length > 1)
  if (!query.length) return null
  const scored = ctx.exercises
    .map((e) => {
      const raw = Math.max(...[e.name, ...e.aliases].map((n) => similarity(query, contentWords(n))))
      const bonus = raw >= 0.5 ? (e.id === ctx.currentId ? 0.15 : ctx.inWorkout.includes(e.id) ? 0.1 : 0) : 0
      return { id: e.id, raw, score: raw + bonus }
    })
    .sort((x, y) => y.score - x.score)
  const [first, second] = scored
  if (!first || first.raw < 0.5) return null
  return { id: first.id, confident: first.score >= 0.75 && first.score - (second?.score ?? 0) >= 0.05 }
}

interface Numbers {
  weight?: number
  sign?: 'plus' | 'minus'
  reps?: number
  sets?: number
  guess: boolean
}

function readNumbers(tokens: Token[], bodyweight: boolean): Numbers {
  // Лишаємо тільки числа та службові слова, щоб назва вправи не заважала
  const t = tokens.filter((x) => isNum(x) || isKeyword(x.word))
  const word = (i: number) => (t[i] && !isNum(t[i]) ? (t[i] as { word: string }).word : '')
  const used = new Set<number>()
  const r: Numbers = { guess: false }

  t.forEach((tok, i) => {
    if (!isNum(tok) || used.has(i)) return
    const prev = word(i - 1)
    const next = word(i + 1)
    const take = () => used.add(i)
    if (WEIGHT.test(prev) && r.weight === undefined) return void (take(), (r.weight = tok.num))
    if (SETS.test(next) && r.sets === undefined) return void (take(), (r.sets = tok.num))
    if (REPS.test(next) && r.reps === undefined) return void (take(), (r.reps = tok.num))
    if (r.weight === undefined && (KG.test(next) || WEIGHT.test(prev) || ASSIST.test(prev) || prev === 'плюс' || prev === 'мінус' || (WEIGHT.test(word(i - 2)) && !isNum(t[i - 1])))) {
      take()
      r.weight = tok.num
      if (prev === 'плюс') r.sign = 'plus'
      if (prev === 'мінус' || ASSIST.test(prev)) r.sign = 'minus'
      else if (KG.test(next) && word(i - 1) === '' && word(i - 2) === 'плюс') r.sign = 'plus'
      return
    }
    // «три по десять»: мале число перед «по» — це підходи, велике — вага
    const after = t[i + 2]
    if (next === 'по' && isNum(after) && tok.num <= 6 && r.sets === undefined && r.reps === undefined && !KG.test(word(i + 3))) {
      take()
      used.add(i + 2)
      r.sets = tok.num
      r.reps = after.num
    }
  })

  const rest = t.map((x, i) => (isNum(x) && !used.has(i) ? x.num : null)).filter((x): x is number => x !== null)
  for (const n of rest.splice(0)) {
    // Без позначок діє порядок: вага → повторення → підходи
    if (r.weight === undefined && !(bodyweight && r.reps === undefined && rest.length === 0 && countRest(t, used) === 1)) {
      if (r.reps !== undefined && r.sets !== undefined) r.weight = n
      else if (r.reps !== undefined && r.sets === undefined && n <= 6 && !bodyweight) (r.sets = n), (r.guess = true)
      else r.weight = n
    } else if (r.reps === undefined) r.reps = n
    else if (r.sets === undefined) r.sets = n
    else r.guess = true
  }
  return r
}
const countRest = (t: Token[], used: Set<number>) => t.filter((x, i) => isNum(x) && !used.has(i)).length

export function parseVoice(text: string, ctx: VoiceContext): VoiceAction {
  let s = normalize(text)
  if (!s) return { kind: 'unknown', reason: 'Нічого не почув' }
  if (UNDO.test(s)) return { kind: 'undo' }
  const wantsRepeat = s.search(REPEAT) >= 0
  s = s.replace(REPEAT, ' ').replace(/\s+/g, ' ').trim()
  const warmup = s.search(WARMUP) >= 0
  s = s.replace(WARMUP, ' ').replace(/\s+/g, ' ').trim()

  const tokens = tokenize(s)
  const names = tokens.filter((x): x is { word: string } => !isNum(x) && !isKeyword(x.word)).map((x) => x.word)
  const hasNumbers = tokens.some(isNum)
  const match = matchExercise(names, ctx)
  // «Підтягування з підтримкою» — це гравітрон, а не звичайні підтягування
  if (match && ASSISTED[match.id] && tokens.some((x) => !isNum(x) && ASSIST.test(x.word))) match.id = ASSISTED[match.id]

  if (!hasNumbers) {
    if (wantsRepeat) return { kind: 'repeat' }
    if (match) return { kind: 'select', exerciseId: match.id, confident: match.confident }
    return { kind: 'unknown', reason: `Не розпізнав: «${text.trim()}»` }
  }

  const issues: string[] = []
  const exerciseId = match?.id ?? ctx.currentId
  if (!exerciseId) return { kind: 'unknown', reason: 'Спершу обери вправу або назви її' }
  if (match && !match.confident) issues.push('Перевір вправу')
  if (!match && names.length) issues.push(`Не впізнав «${names.join(' ')}»`)

  const exercise = ctx.exercises.find((e) => e.id === exerciseId)!
  const body = exercise.loadType !== 'external'
  const last = ctx.last(exerciseId)
  const n = readNumbers(tokens, body)
  let { weight, reps } = n
  const sets = n.sets ?? 1
  if (n.guess) issues.push('Перевір числа')

  if (exercise.loadType === 'external') {
    if (n.sign && weight !== undefined) {
      if (last) weight = Math.max(0, last.weight + (n.sign === 'plus' ? weight : -weight))
      issues.push('Перевір вагу')
    } else if (weight !== undefined && reps === undefined) {
      // Одне число: мале скоріше за все повторення з тією самою вагою
      const explicit = tokens.some((x) => !isNum(x) && (KG.test(x.word) || WEIGHT.test(x.word)))
      if (!explicit && weight <= 20 && last) (reps = weight), (weight = last.weight)
      issues.push('Почув одне число')
    }
    if (weight === undefined && last) weight = last.weight
  } else {
    if (exercise.loadType === 'bodyweight' && n.sign === 'minus') issues.push('Для підтримки обери вправу в гравітроні')
    if (exercise.loadType === 'bodyweight' && weight !== undefined && !n.sign && !tokens.some((x) => !isNum(x) && (KG.test(x.word) || WEIGHT.test(x.word)))) issues.push('Це додаткова вага?')
    if (weight === undefined) weight = exercise.loadType === 'bodyweight' ? 0 : last?.weight
  }
  if (reps === undefined) (reps = last?.reps), issues.push('Не почув повторення')
  if (weight === undefined || reps === undefined) return { kind: 'unknown', reason: 'Скажи вагу й повторення, наприклад «80 на 10»' }
  if (weight < 0 || weight > 500 || reps < 1 || reps > 100 || !Number.isInteger(reps) || sets < 1 || sets > 10 || !Number.isInteger(sets)) {
    return { kind: 'unknown', reason: `Нереальні числа: «${text.trim()}»` }
  }
  if (!warmup && last && last.weight > 0 && Math.abs(weight - last.weight) / last.weight > 0.3) issues.push('Вага сильно відрізняється від попередньої')
  return { kind: 'log', exerciseId, weight, reps, sets, warmup, confident: issues.length === 0, issues: [...new Set(issues)] }
}

/** Розпізнавач дає кілька варіантів: беремо перший упевнений, інакше перший зрозумілий. */
export function parseBest(alternatives: string[], ctx: VoiceContext): { text: string; action: VoiceAction } {
  const parsed = alternatives.map((text) => ({ text, action: parseVoice(text, ctx) }))
  const sure = parsed.find(({ action: a }) => a.kind === 'undo' || a.kind === 'repeat' || ((a.kind === 'log' || a.kind === 'select') && a.confident))
  return sure ?? parsed.find((p) => p.action.kind !== 'unknown') ?? parsed[0] ?? { text: '', action: { kind: 'unknown', reason: 'Нічого не почув' } }
}
