import { describe, expect, it } from 'vitest'
import { CATALOG } from '../../src/domain/catalog.ts'
import { normalize, tokenize } from '../../src/voice/numbers-uk.ts'
import { parseBest, parseVoice, type VoiceContext } from '../../src/voice/parser.ts'

const ctx = (currentId: string | null = 'bench-press', last: Record<string, { weight: number; reps: number }> = { 'bench-press': { weight: 80, reps: 10 } }): VoiceContext => ({
  exercises: CATALOG, currentId, inWorkout: currentId ? [currentId] : [], last: (id) => last[id] ?? null,
})
const nums = (s: string) => tokenize(normalize(s)).flatMap((t) => ('num' in t ? [t.num] : []))

describe('числівники', () => {
  it.each<[string, number[]]>([
    ['вісімдесят', [80]],
    ["п'ятдесят п’ять", [55]],
    ['сто двадцять два', [122]],
    ['вісімдесят десять', [80, 10]],
    ['двадцять дванадцять', [20, 12]],
    ['вісім десять', [8, 10]],
    ['сто десять вісім', [110, 8]],
    ['сто', [100]],
    ['двісті п\'ять', [205]],
    ['вісімдесят два з половиною', [82.5]],
    ['82 з половиною', [82.5]],
    ['82,5', [82.5]],
    ['82.5', [82.5]],
    ['82 і 5', [82.5]],
    ['сорок сім цілих п\'ять десятих', [47.5]],
    ['31 ціла і 25 сотих', [31.25]],
    ['півтора', [1.5]],
    ['80х10', [80, 10]],
    ['80×10', [80, 10]],
    ['80кг', [80]],
  ])('%s', (s, out) => expect(nums(s)).toEqual(out))
})

describe('підхід у поточній вправі', () => {
  it.each<[string, number, number, number]>([
    ['вісімдесят на десять', 80, 10, 1],
    ['80 на 10', 80, 10, 1],
    ['80 кг 10 разів', 80, 10, 1],
    ['80 кілограм на 10 повторень', 80, 10, 1],
    ['80 кілограмів десять', 80, 10, 1],
    ['10 разів по 80', 80, 10, 1],
    ['10 разів 80 кг', 80, 10, 1],
    ['10 повторень з вагою 75', 75, 10, 1],
    ['вага 85 повторень 8', 85, 8, 1],
    ['80 по 10', 80, 10, 1],
    ['80 10', 80, 10, 1],
    ['80х10', 80, 10, 1],
    ['82,5 на 8', 82.5, 8, 1],
    ['вісімдесят два з половиною на вісім', 82.5, 8, 1],
    ["вісімдесят п'ять кіло на шість", 85, 6, 1],
    ['запиши 80 на 9', 80, 9, 1],
    ['зробив 80 на 9', 80, 9, 1],
    ['ще один 80 на 8', 80, 8, 1],
    ['три по десять з вагою 60', 60, 10, 3],
    ['3 по 10 60 кг', 60, 10, 3],
    ['60 кг 3 по 10', 60, 10, 3],
    ['3 підходи по 10 по 60 кг', 60, 10, 3],
    ['три підходи 80 на 10', 80, 10, 3],
    ['80 на 10 на 3', 80, 10, 3],
    ['80 кг 4 підходи по 8 разів', 80, 8, 4],
    ['12 разів', 80, 12, 1],
  ])('%s', (s, weight, reps, sets) => {
    expect(parseVoice(s, ctx())).toMatchObject({ kind: 'log', exerciseId: 'bench-press', weight, reps, sets, confident: true })
  })
})

describe('назви вправ', () => {
  it.each<[string, string, number, number]>([
    ['жим лежачи 82 з половиною на 8', 'bench-press', 82.5, 8],
    ['жим лежа 80 на 10', 'bench-press', 80, 10],
    ['присідання 100 на 5', 'squat', 100, 5],
    ['присідань 100 на 5', 'squat', 100, 5],
    ['станова сто сорок на три', 'deadlift', 140, 3],
    ['станова тяга 140 на 3', 'deadlift', 140, 3],
    ['румунська тяга 90 на 10', 'romanian-deadlift', 90, 10],
    ['жим гантелей 30 на 10', 'db-bench-press', 30, 10],
    ['жим ногами 200 на 12', 'leg-press', 200, 12],
    ['тяга верхнього блоку 60 на 12', 'lat-pulldown', 60, 12],
    ['верхній блок 60 на 12', 'lat-pulldown', 60, 12],
    ['тяга до обличчя 25 на 15', 'face-pull', 25, 15],
    ['молотки 14 на 12', 'hammer-curl', 14, 12],
    ['згинання ніг 45 на 12', 'leg-curl', 45, 12],
    ['французький жим 30 на 10', 'french-press', 30, 10],
    ['армійський жим 50 на 6', 'overhead-press', 50, 6],
  ])('%s', (s, exerciseId, weight, reps) => {
    expect(parseVoice(s, ctx(null))).toMatchObject({ kind: 'log', exerciseId, weight, reps, confident: true })
  })
  it('лише назва перемикає вправу', () => expect(parseVoice('присідання зі штангою', ctx())).toMatchObject({ kind: 'select', exerciseId: 'squat' }))
  it('«жим» залишається в поточній вправі', () => expect(parseVoice('жим 80 на 10', ctx())).toMatchObject({ exerciseId: 'bench-press', weight: 80 }))
  it('кожна назва й синонім каталогу ведуть до своєї вправи', () => {
    const wrong = CATALOG.flatMap((e) => [e.name, ...e.aliases].map((n) => [n, e.id, parseVoice(n, ctx(null))] as const))
      .filter(([, id, a]) => !(a.kind === 'select' && a.exerciseId === id))
      .map(([n, id, a]) => `${n}: ${id} → ${'exerciseId' in a ? a.exerciseId : a.kind}`)
    expect(wrong).toEqual([])
  })
})

describe('власна вага', () => {
  it.each<[string, string, number, number, number]>([
    ['підтягування 8', 'pull-up', 0, 8, 1],
    ['підтягування вісім разів', 'pull-up', 0, 8, 1],
    ['підтягування 3 по 8', 'pull-up', 0, 8, 3],
    ['підтягування плюс 10 на 6', 'pull-up', 10, 6, 1],
    ['підтягування +10 кг на 6', 'pull-up', 10, 6, 1],
    ['бруси плюс двадцять на вісім', 'dips', 20, 8, 1],
    ['віджимання 25', 'push-up', 0, 25, 1],
    ['гравітрон підтримка 20 на 8', 'assisted-pull-up', 20, 8, 1],
    ['гравітрон мінус 20 на 8', 'assisted-pull-up', 20, 8, 1],
  ])('%s', (s, exerciseId, weight, reps, sets) => {
    expect(parseVoice(s, ctx(null))).toMatchObject({ kind: 'log', exerciseId, weight, reps, sets, confident: true })
  })
  it('«плюс 10 на 6» у поточних підтягуваннях', () => expect(parseVoice('плюс 10 на 6', ctx('pull-up'))).toMatchObject({ weight: 10, reps: 6, confident: true }))
  it('«10 на 3» у підтягуваннях неоднозначне', () => expect(parseVoice('10 на 3', ctx('pull-up'))).toMatchObject({ confident: false }))
})

describe('команди', () => {
  it.each(['скасуй', 'відміни', 'відміна', 'видали останній підхід', 'ой скасуй'])('%s → undo', (s) => expect(parseVoice(s, ctx()).kind).toBe('undo'))
  it.each(['ще один такий самий', 'ще раз', 'так само', 'такий самий', 'повтори', 'те саме', 'ще один підхід'])('%s → repeat', (s) => expect(parseVoice(s, ctx()).kind).toBe('repeat'))
  it('розминка', () => expect(parseVoice('розминка 40 на 10', ctx())).toMatchObject({ warmup: true, weight: 40, reps: 10, confident: true }))
})

describe('потребує підтвердження або відмови', () => {
  it('вага відрізняється більш ніж на 30%', () => expect(parseVoice('18 на 10', ctx())).toMatchObject({ kind: 'log', weight: 18, confident: false }))
  it('одне мале число: повторення з попередньою вагою', () => expect(parseVoice('десять', ctx())).toMatchObject({ weight: 80, reps: 10, confident: false }))
  it('одне велике число: вага', () => expect(parseVoice('вісімдесят вісім', ctx())).toMatchObject({ weight: 88, confident: false }))
  it('невідома вправа не записується мовчки в поточну', () => expect(parseVoice('кардіо велосипед 80 на 10', ctx())).toMatchObject({ confident: false }))
  it('нереальні числа', () => expect(parseVoice('8010 на 5', ctx()).kind).toBe('unknown'))
  it('немає вправи', () => expect(parseVoice('80 на 10', ctx(null)).kind).toBe('unknown'))
  it('дробові повторення', () => expect(parseVoice('80 на 10,5', ctx()).kind).toBe('unknown'))
  it('шум', () => expect(parseVoice('агов привіт', ctx()).kind).toBe('unknown'))
  it('порожньо', () => expect(parseVoice('  ', ctx()).kind).toBe('unknown'))
})

it('з кількох варіантів розпізнавання береться перший упевнений', () => {
  expect(parseBest(['вісім на десять', '80 на 10'], ctx())).toMatchObject({ text: '80 на 10', action: { weight: 80, reps: 10 } })
})
