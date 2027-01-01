import { useEffect, useRef } from 'react'
import { day, kg, num, plural } from '../../ui/format.ts'
import { by } from '../../ui/look.ts'
import type { MonthPost } from './bros.ts'

/** at — останній день із тридцяти */
export type Card = Omit<MonthPost, 'month' | 'created_at'> & { name: string; at: string }

const W = 1080
const PAD = 72
const ROW = 120
const FONT = "system-ui, -apple-system, 'Segoe UI', sans-serif"
const [INK, MUTED, MARK, TILE, LINE] = by(['#f5f9ff', '#a3b8dc', '#7fb2ff', 'rgba(127,178,255,.13)', 'rgba(127,178,255,.22)'], ['#3b0d26', '#85496a', '#c2185b', 'rgba(255,255,255,.75)', 'rgba(219,31,119,.2)'])
const BACK = by(['#15398a', '#0b1f4b', '#071229'], ['#ffb9d8', '#ffe1ed', '#fff8fb'])
const LOGO_INK = by(['#fff', '#3f86ff'], ['#3b0d26', '#e0267d'])
/** Той самий знак, що й у public/icon.svg */
const D = 'M72 136h124l48 48v144l-48 48H72zM128 192v128h44l16-16v-96l-16-16z'
const G = 'M316 136h76l48 48v32h-56v-8l-16-16h-28l-16 16v96l16 16h28l16-16v-14h-32v-48h88v86l-48 48h-76l-48-48V184z'

const tonnes = (n: number) => (n >= 1000 ? `${num(n / 1000, 1)}\u00a0т` : `${num(n, 0)}\u00a0кг`)
const count = (n: number, one: string, few: string, many: string): [string, string] => [num(n), plural(n, one, few, many).replace(/^\S+ /, '')]
const tiles = (c: Card): [string, string][] => [
  ...(c.workouts === null ? [] : [count(c.workouts, 'тренування', 'тренування', 'тренувань')]),
  ...(c.tonnage === null ? [] : [[tonnes(c.tonnage), 'піднято'] as [string, string]]),
  ...(c.sets === null ? [] : [count(c.sets, 'підхід', 'підходи', 'підходів')]),
]
interface Line { title: string; note: string; gain: string; value: string }
const grown = (from: number, to: number) => (to - from >= 0.05 ? `+${num(to - from, 1)}\u00a0кг` : '')
const lines = (c: Card): Line[] => c.lifts.map((l) => ({
  title: l.name, note: `на один раз ${num(l.to, 1)}\u00a0кг`, gain: grown(l.from, l.to), value: l.weight && l.reps ? `${kg(l.weight)} × ${l.reps}` : `${num(l.to, 1)}\u00a0кг`,
}))
const body = (c: Card): Line[] => (c.weight_from === null || c.weight_to === null ? [] : [{ title: 'Вага тіла', note: `було ${num(c.weight_from, 1)}\u00a0кг`, gain: '', value: `${num(c.weight_to, 1)}\u00a0кг` }])
const period = (c: Card) => `${day(new Date(new Date(c.at).getTime() - 29 * 86_400_000).toISOString())} – ${day(c.at)}`

/** Те саме словами: для екранних читачів */
export const cardText = (c: Card) => [`${c.name}: підсумок за 30 днів`, ...tiles(c).map((t) => t.join(' ')), ...[...lines(c), ...body(c)].map((l) => `${l.title} ${l.value}, ${[l.note, l.gain].filter(Boolean).join(' ')}`)].join('. ').replaceAll('\u00a0', ' ')

function draw(canvas: HTMLCanvasElement, c: Card) {
  const [stats, lifts, weight] = [tiles(c), lines(c), body(c)]
  const top = 400
  const afterStats = top + (stats.length ? 220 : -30)
  const afterLifts = afterStats + (lifts.length ? 100 + ROW * lifts.length : 0)
  canvas.width = W
  canvas.height = afterLifts + (weight.length ? 40 + ROW : 0) + 120
  const x = canvas.getContext('2d')!
  const text = (s: string, left: number, y: number, size: number, color: string, weightOf = 400, align: CanvasTextAlign = 'left', max = Infinity) => {
    x.font = `${weightOf} ${size}px ${FONT}`
    x.fillStyle = color
    x.textAlign = align
    let out = s
    while (out.length > 1 && x.measureText(out).width > max) out = `${out.replace(/…$/, '').slice(0, -1).trimEnd()}…`
    x.fillText(out, left, y)
    return x.measureText(out).width
  }
  const box = (left: number, y: number, w: number, h: number, r: number) => { x.beginPath(); x.roundRect(left, y, w, h, r); x.fill() }

  const bg = x.createLinearGradient(0, 0, W * 0.4, canvas.height)
  bg.addColorStop(0, BACK[0]); bg.addColorStop(0.45, BACK[1]); bg.addColorStop(1, BACK[2])
  x.fillStyle = bg
  x.fillRect(0, 0, W, canvas.height)

  x.save()
  x.translate(PAD - 20, 40)
  x.scale(0.28, 0.28)
  x.fillStyle = LOGO_INK[0]; x.fill(new Path2D(D), 'evenodd')
  x.fillStyle = LOGO_INK[1]; x.fill(new Path2D(G), 'evenodd')
  x.restore()
  text('Dirty Gym', PAD + 124, 126, 44, INK, 700)
  text(period(c), W - PAD, 126, 38, MUTED, 400, 'right')
  text(c.name, PAD, 270, 92, INK, 800, 'left', W - PAD * 2)
  text('Підсумок за 30 днів', PAD, 336, 44, MUTED)

  const gap = 24
  const w = (W - PAD * 2 - gap * (stats.length - 1)) / stats.length
  stats.forEach(([value, label], i) => {
    const left = PAD + i * (w + gap)
    x.fillStyle = TILE
    box(left, top, w, 200, 32)
    text(value, left + w / 2, top + 106, 80, INK, 800, 'center', w - 24)
    text(label, left + w / 2, top + 162, 38, MUTED, 400, 'center', w - 24)
  })

  const row = (l: Line, y: number, line: boolean) => {
    if (line) { x.fillStyle = LINE; x.fillRect(PAD, y, W - PAD * 2, 2) }
    const width = text(l.value, W - PAD, y + 78, 54, INK, 800, 'right')
    text(l.title, PAD, y + 54, 46, INK, 600, 'left', W - PAD * 2 - width - 32)
    const note = text(l.note, PAD, y + 102, 38, MUTED)
    if (l.gain) text(l.gain, PAD + note + 18, y + 102, 38, MARK, 700)
  }
  if (lifts.length) text(lifts.length > 1 ? 'Найкращі підходи' : 'Найкращий підхід', PAD, afterStats + 72, 44, MARK, 700)
  lifts.forEach((l, i) => row(l, afterStats + 100 + i * ROW, i > 0))
  weight.forEach((l) => row(l, afterLifts + 30, lifts.length > 0))
  text(location.host, W / 2, canvas.height - 44, 36, MUTED, 400, 'center')
}

/** Картинку малює кожен пристрій сам із чисел: завантажувати й зберігати файл не треба */
export function MonthCard({ card, className = '', canvasRef }: { card: Card; className?: string; canvasRef?: { current: HTMLCanvasElement | null } }) {
  const own = useRef<HTMLCanvasElement>(null)
  const ref = canvasRef ?? own
  const label = cardText(card)
  // Однаковий підпис і дати означають однакову картинку
  useEffect(() => draw(ref.current!, card), [label, card.at])
  return <canvas ref={ref} role="img" aria-label={label} className={`rise rounded-2xl ${className}`} />
}
export const cardFile = (canvas: HTMLCanvasElement) => new Promise<File>((ok, fail) => canvas.toBlob((b) => (b ? ok(new File([b], 'dirty-gym.png', { type: 'image/png' })) : fail(new Error('canvas'))), 'image/png'))
