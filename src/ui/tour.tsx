import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react'
import { Icon } from './kit.tsx'

/** at = значення data-tour на елементі, до якого веде стрілка */
export interface Step { at: string; title: string; text: string }

// intro: чи показували вітання на цьому пристрої. tips: підказки першого тренування, яких людина ще не бачила.
const DONE = 'intro'
const TIPS = 'tips'
type Phase = 'unknown' | 'show' | 'done'
let phase: Phase = localStorage.getItem(DONE) ? 'done' : 'unknown'
const subs = new Set<() => void>()
export const useIntro = () => useSyncExternalStore((f) => (subs.add(f), () => void subs.delete(f)), () => phase)
export function setIntro(p: Phase) {
  phase = p
  if (p === 'done') localStorage.setItem(DONE, '1')
  if (p === 'show') localStorage.setItem(TIPS, 'log leave')
  subs.forEach((f) => f())
}
const tips = () => (localStorage.getItem(TIPS) ?? '').split(' ').filter(Boolean)
export const dropTips = () => localStorage.removeItem(TIPS)

interface Box { x: number; y: number; w: number; h: number }
const find = (at: string) => document.querySelector<HTMLElement>(`[data-tour="${at}"]`)
const measure = (at: string): Box | null => {
  const r = find(at)?.getBoundingClientRect()
  return r && r.width ? { x: r.left, y: r.top, w: r.width, h: r.height } : null
}

/** Затемнює екран, підсвічує справжню кнопку й веде до неї стрілкою. Дотик будь-де = далі. */
export function Tour({ steps, onEnd }: { steps: Step[]; onEnd: (skipped: boolean) => void }) {
  const ref = useRef<HTMLDialogElement>(null)
  const [i, setI] = useState(0)
  const [box, setBox] = useState<Box | null>(null)
  const step = steps[i]
  const next = () => (i + 1 < steps.length ? setI(i + 1) : onEnd(false))
  useEffect(() => {
    const d = ref.current!
    if (!d.open) d.showModal()
    return () => d.close()
  }, [])
  useLayoutEffect(() => {
    // Кнопки немає на екрані (наприклад, тренування вже триває): цей крок пропускаємо
    if (!measure(step.at)) return next()
    const el = find(step.at)!
    if (!el.closest('nav')) el.scrollIntoView({ block: 'nearest' })
    const track = () => setBox((old) => { const b = measure(step.at); return b && old && b.x === old.x && b.y === old.y && b.w === old.w && b.h === old.h ? old : b })
    track()
    // Екран ще доїжджає анімацією, повертається або гортається
    const timer = setInterval(track, 120)
    return () => clearInterval(timer)
  }, [i])
  const below = !!box && box.y + box.h / 2 < innerHeight / 2
  const center = box ? Math.min(Math.max(box.x + box.w / 2, 28), innerWidth - 28) : 0
  return (
    <dialog ref={ref} aria-label="Підказки" className="tour fixed inset-0 m-0 h-dvh max-h-none w-screen max-w-none overflow-hidden bg-transparent p-0 text-ink outline-none"
      onCancel={(e) => { e.preventDefault(); onEnd(true) }} onClick={next}>
      {box && <>
        <div aria-hidden className="tour-hole" style={{ left: box.x - 6, top: box.y - 6, width: box.w + 12, height: box.h + 12 }} />
        <div className="absolute inset-x-0" style={below ? { top: box.y + box.h + 12 } : { bottom: innerHeight - box.y + 12 }}>
          <div className={`flex ${below ? 'flex-col' : 'flex-col-reverse'}`}>
            <span aria-hidden className="h-9 w-9 text-white transition-[margin] duration-300" style={{ marginLeft: center - 18 }}><span className={`block ${below ? 'rotate-180' : ''}`}><span className="point-down block"><Icon name="down" size={36} /></span></span></span>
            <div key={i} className="rise mx-4 max-w-md rounded-2xl bg-surface p-4 shadow-xl sm:mx-auto sm:w-full" role="status">
              <p className="h2">{step.title}</p>
              <p className="mt-1 text-muted">{step.text}</p>
              <div className="mt-3 flex items-center justify-between gap-3">
                {steps.length > 1 ? <span className="text-[14px] text-muted tabular-nums" aria-label={`Підказка ${i + 1} з ${steps.length}`}>{i + 1} / {steps.length}</span> : <span />}
                <span className="flex gap-2">
                  {i + 1 < steps.length && <button type="button" className="min-h-11 px-3 text-muted" onClick={(e) => { e.stopPropagation(); onEnd(true) }}>Пропустити</button>}
                  <button type="button" className="btn btn-main !min-h-11" onClick={(e) => { e.stopPropagation(); next() }}>{i + 1 < steps.length ? 'Далі' : 'Зрозуміло'}</button>
                </span>
              </div>
            </div>
          </div>
        </div>
      </>}
    </dialog>
  )
}

/** Підказка першого тренування: з'являється один раз, коли when стає true */
export function Tip({ id, when, steps }: { id: string; when: boolean; steps: Step[] }) {
  const [open, setOpen] = useState(false)
  useEffect(() => {
    if (!when || !tips().includes(id)) return
    const timer = setTimeout(() => { if (!document.querySelector('dialog[open]')) setOpen(true) }, 600)
    return () => clearTimeout(timer)
  }, [when, id])
  if (!open) return null
  return <Tour steps={steps} onEnd={(skipped) => { setOpen(false); if (skipped) dropTips(); else localStorage.setItem(TIPS, tips().filter((t) => t !== id).join(' ')) }} />
}
