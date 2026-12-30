/** Українські числівники → числа. Працює на вже нормалізованому тексті без апострофів. */

const forms: Record<number, string> = {
  0: 'нуль нуля',
  1: 'один одна одне одну одного одному одним',
  2: 'два дві двох двом двома',
  3: 'три трьох трьом трьома',
  4: 'чотири чотирьох чотирьом чотирма',
  5: 'пять пяти пятьох пятьма',
  6: 'шість шести шістьох шістьма',
  7: 'сім семи сімох сьома сімома',
  8: 'вісім восьми вісьмох вісьма вісьмома',
  9: 'девять девяти девятьох девятьма',
  10: 'десять десяти десятьох десятьма',
  11: 'одинадцять одинадцяти',
  12: 'дванадцять дванадцяти',
  13: 'тринадцять тринадцяти',
  14: 'чотирнадцять чотирнадцяти',
  15: 'пятнадцять пятнадцяти',
  16: 'шістнадцять шістнадцяти',
  17: 'сімнадцять сімнадцяти',
  18: 'вісімнадцять вісімнадцяти',
  19: 'девятнадцять девятнадцяти',
  20: 'двадцять двадцяти',
  30: 'тридцять тридцяти',
  40: 'сорок сорока',
  50: 'пятдесят пятдесяти',
  60: 'шістдесят шістдесяти',
  70: 'сімдесят сімдесяти',
  80: 'вісімдесят вісімдесяти',
  90: 'девяносто девяноста',
  100: 'сто ста',
  200: 'двісті двохсот',
  300: 'триста трьохсот',
  400: 'чотириста чотирьохсот',
}
const WORDS = new Map<string, number>()
for (const [n, words] of Object.entries(forms)) for (const w of words.split(' ')) WORDS.set(w, Number(n))

export type Token = { num: number } | { word: string }
export const isNum = (t: Token | undefined): t is { num: number } => !!t && 'num' in t

export function normalize(text: string): string {
  return text
    .toLowerCase()
    .replace(/['’ʼ`´"«»]/g, '')
    .replace(/(\d)[.,](\d)/g, '$1.$2')
    .replace(/(\d)\s*[xх×*/]\s*(?=\d)/g, '$1 на ')
    .replace(/(^|\s)\+\s*(?=\d)/g, '$1плюс ')
    .replace(/(^|\s)[-−–]\s*(?=\d)/g, '$1мінус ')
    .replace(/(\d)([а-яіїєґ])/g, '$1 $2')
    .replace(/[^\p{L}\d.\s]/gu, ' ')
    .replace(/\.(?!\d)/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

const slot = (n: number) => (n >= 100 ? 3 : n >= 20 ? 2 : n >= 10 ? 1.5 : 1)

export function tokenize(normalized: string): Token[] {
  const words = normalized.split(' ').filter(Boolean)
  const out: Token[] = []
  for (let i = 0; i < words.length; ) {
    if (/^\d+(\.\d+)?$/.test(words[i])) {
      out.push({ num: Number(words[i++]) })
    } else if (words[i] === 'півтора') {
      out.push({ num: 1.5 })
      i++
    } else if (WORDS.has(words[i])) {
      // сто → двадцять → п'ять: кожен наступний розряд має бути меншим, інакше це вже нове число
      let total = 0
      let prev = 4
      while (i < words.length && WORDS.has(words[i])) {
        const n = WORDS.get(words[i])!
        const s = slot(n)
        if (s >= prev || (s === 1.5 && prev === 2) || (n === 0 && prev !== 4)) break
        total += n
        prev = s === 1.5 ? 1 : s
        i++
        if (n === 0) break
      }
      out.push({ num: total })
    } else {
      out.push({ word: words[i++] })
      continue
    }
    // Дробова частина одразу після числа
    const cur = out.at(-1) as { num: number }
    if (Number.isInteger(cur.num)) {
      const [a, b, c] = words.slice(i, i + 3)
      if ((a === 'з' || a === 'із' || a === 'і' || a === 'та') && (b === 'половиною' || b === 'половина')) {
        cur.num += 0.5
        i += 2
      } else if (/^ціл/.test(a ?? '')) {
        const j = b === 'і' || b === 'та' ? i + 2 : i + 1
        const f = words[j]
        const frac = f && /^\d+$/.test(f) ? Number(f) : WORDS.get(f ?? '')
        if (frac !== undefined && frac < 100) {
          cur.num += frac < 10 ? frac / 10 : frac / 100
          i = j + 1
          if (/^(десят|сот)(их|а|і)$/.test(words[i] ?? '')) i++
        }
      } else if ((a === 'і' || a === 'та' || a === 'кома' || a === 'крапка') && (b === '5' || b === 'пять') && (cur.num >= 20 || a === 'кома' || a === 'крапка') && c !== 'раз' && c !== 'разів') {
        cur.num += 0.5
        i += 2
      }
    }
  }
  return out
}
