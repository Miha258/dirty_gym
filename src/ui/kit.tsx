import { lively } from './confetti.ts'
import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react'
import { parseNum } from './format.ts'

const PATHS = {
  today: 'M4 9v6M7 6v12M17 6v12M20 9v6M7 12h10',
  progress: 'M4 19h16M6 15l4-5 4 3 5-7',
  body: 'M12 7a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5M6 10h12M12 10v5M12 15l-3 7M12 15l3 7',
  history: 'M12 7v5l3 2M21 12a9 9 0 1 1-3-6.7M21 3v5h-5',
  more: 'M5 12h.01M12 12h.01M19 12h.01',
  mic: 'M12 15a3 3 0 0 0 3-3V6a3 3 0 0 0-6 0v6a3 3 0 0 0 3 3M6 11v1a6 6 0 0 0 12 0v-1M12 18v3',
  plus: 'M12 5v14M5 12h14',
  minus: 'M5 12h14',
  close: 'M6 6l12 12M18 6L6 18',
  tune: 'M4 7h10M18 7h2M4 17h2M10 17h10M16 5v4M8 15v4',
  up: 'M12 19V5M6 11l6-6 6 6',
  down: 'M12 5v14M6 13l6 6 6-6',
  same: 'M6 9h12M6 15h12',
  star: 'M12 3l2.7 5.7 6.3.9-4.5 4.4 1 6.2L12 17.300l-5.500 2.900 1-6.200L3 9.600l6.300-.9z',
  back: 'M15 5l-7 7 7 7',
  camera: 'M4 8h3l2-3h6l2 3h3v11H4zM12 16.500a3.500 3.500 0 1 0 0-7 3.500 3.500 0 0 0 0 7',
  video: 'M3 6h12v12H3zM15 10.500l6-3v9l-6-3',
  play: 'M8 5v14l11-7z',
  feed: 'M4 5h16v14H4zM8 9h8M8 12.500h8M8 16h4',
  people: 'M9 11a3.500 3.500 0 1 0 0-7 3.500 3.500 0 0 0 0 7M2.500 20a6.500 6.500 0 0 1 13 0M16 4.500a3.500 3.500 0 0 1 0 6M18.500 14.500a6.500 6.500 0 0 1 3 5.500',
  check: 'M5 12.500l4.500 4.500L19 7.500',
  share: 'M12 15V3M8 7l4-4 4 4M5 12v8h14v-8',
  homeAdd: 'M7 4h10a3 3 0 0 1 3 3v10a3 3 0 0 1-3 3H7a3 3 0 0 1-3-3V7a3 3 0 0 1 3-3zM12 8.500v7M8.500 12h7',
  chevron: 'M6 9l6 6 6-6',
  keyboard: 'M3 7h18v10H3zM7 11h.01M12 11h.01M17 11h.01M8 14h8',
} as const
export type IconName = keyof typeof PATHS
export const Icon = ({ name, size = 24 }: { name: IconName; size?: number }) => (
  <svg className="flex-none" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={name === 'more' ? 3 : 2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={PATHS[name]} /></svg>
)

/** Нижня шторка на нативному dialog: фокус і Escape працюють самі */
export function Sheet({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const d = ref.current!
    if (!d.open) d.showModal()
    // Інакше фокус стає на хрестик, і iPhone малює навколо нього рамку
    ;(d.querySelector<HTMLElement>('[data-autofocus]') ?? d).focus()
    return () => d.close()
  }, [])
  return (
    <dialog ref={ref} tabIndex={-1} aria-label={title} onCancel={(e) => { e.preventDefault(); onClose() }} onClick={(e) => e.target === ref.current && onClose()}
      className="fixed inset-x-0 bottom-0 top-auto m-0 mx-auto w-full max-w-lg max-h-[88dvh] rounded-t-3xl bg-surface text-ink p-0 outline-none backdrop:bg-black/60 md:bottom-auto md:top-1/2 md:-translate-y-1/2 md:rounded-3xl">
      <div className="flex max-h-[88dvh] flex-col">
        <div className="flex items-center justify-between gap-3 pl-5 pr-2 pt-2">
          <h2 className="h2">{title}</h2>
          <button type="button" className="grid size-12 place-items-center text-muted" aria-label="Закрити" onClick={onClose}><Icon name="close" /></button>
        </div>
        <div className="overflow-y-auto px-5 pt-1 pb-[max(20px,var(--safe-bottom))]">{children}</div>
      </div>
    </dialog>
  )
}

interface Toast { text: string; action?: { label: string; run: () => void }; tone?: 'bad' }
const ToastCtx = createContext<(t: Toast) => void>(() => {})
export const useToast = () => useContext(ToastCtx)
export function ToastProvider({ children }: { children: ReactNode }) {
  const [toast, setToast] = useState<(Toast & { id: number }) | null>(null)
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined)
  const show = useCallback((t: Toast) => {
    clearTimeout(timer.current)
    setToast({ ...t, id: Date.now() })
    timer.current = setTimeout(() => setToast(null), t.action ? 6000 : 3500)
  }, [])
  return (
    <ToastCtx.Provider value={show}>
      {children}
      <div role="status" className="pointer-events-none fixed inset-x-3 top-[max(12px,env(safe-area-inset-top))] z-50 mx-auto max-w-md">
        {toast && (
          <div key={toast.id} className="toast-in pointer-events-auto flex min-h-14 items-center justify-between gap-3 rounded-2xl bg-ink pl-4 pr-2 text-page shadow-lg">
            <span className="py-3 font-medium">{toast.text}</span>
            {toast.action && <button type="button" className="min-h-12 px-3 font-bold underline underline-offset-4" onClick={() => { toast.action!.run(); setToast(null) }}>{toast.action.label}</button>}
          </div>
        )}
      </div>
    </ToastCtx.Provider>
  )
}

/** Число з великими − / +; дотик до числа відкриває цифрову клавіатуру */
export function Stepper({ label, value, onChange, step, min = 0, max = 999, integer, prefix }: { label: string; value: number | null; onChange: (n: number | null) => void; step: number; min?: number; max?: number; integer?: boolean; prefix?: string }) {
  const [draft, setDraft] = useState<string | null>(null)
  const input = useRef<HTMLInputElement>(null)
  // Число підстрибує в бік зміни
  const nudge = (to: 1 | -1) => { setDraft(null); onChange(clamp((value ?? 0) + to * step)); if (lively()) input.current?.animate([{ transform: `translateY(${to * -7}px) scale(1.08)` }, { transform: 'none' }], { duration: 180, easing: 'ease-out' }) }
  const clamp = (n: number) => Math.min(max, Math.max(min, Math.round(n * 100) / 100))
  const shown = draft ?? (value === null ? '' : String(value).replace('.', ','))
  const btn = 'grid h-14 w-11 flex-none min-[380px]:w-12 place-items-center rounded-xl bg-raised active:brightness-90'
  return (
    <div className="min-w-0">
      <div className="mb-1 text-center text-[13px] text-muted">{label}</div>
      <div className="flex items-center">
        <button type="button" className={btn} aria-label={`${label}: менше`} onClick={() => nudge(-1)}><Icon name="minus" /></button>
        <div className="flex min-w-0 flex-1 items-center justify-center">
          {prefix && <span className="text-xl font-bold text-muted">{prefix}</span>}
          <input ref={input} aria-label={label} inputMode={integer ? 'numeric' : 'decimal'} autoComplete="off" placeholder="—" value={shown}
            style={{ width: `${Math.max(2, shown.length) + 0.4}ch` }}
            className="h-14 min-w-0 max-w-full bg-transparent text-center !text-[26px] font-bold min-[380px]:!text-[30px] tabular-nums outline-none focus:underline focus:decoration-2 focus:underline-offset-8"
            onFocus={(e) => e.target.select()}
            onChange={(e) => {
              setDraft(e.target.value)
              const n = parseNum(e.target.value)
              onChange(n === null ? null : clamp(integer ? Math.round(n) : n))
            }}
            onBlur={() => setDraft(null)}
            onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()} />
        </div>
        <button type="button" className={btn} aria-label={`${label}: більше`} onClick={() => nudge(1)}><Icon name="plus" /></button>
      </div>
    </div>
  )
}

export function Segmented<T extends string>({ label, value, options, onChange }: { label: string; value: T; options: readonly (readonly [T, string])[]; onChange: (v: T) => void }) {
  return (
    <div role="group" aria-label={label} className="relative flex rounded-xl bg-raised p-1">
      <span aria-hidden className="absolute inset-y-1 left-1 rounded-lg bg-surface transition-transform duration-300 ease-[var(--spring)]"
        style={{ width: `calc((100% - 8px) / ${options.length})`, transform: `translateX(${options.findIndex(([v]) => v === value) * 100}%)` }} />
      {options.map(([v, text]) => (
        <button key={v} type="button" aria-pressed={v === value} onClick={() => onChange(v)} className="relative min-h-11 flex-1 basis-0 rounded-lg px-1.5 text-[14px] font-medium text-muted transition-colors aria-pressed:text-ink">{text}</button>
      ))}
    </div>
  )
}

/** Обриси майбутніх карток */
export const Skeleton = () => (
  <div role="status" className="space-y-3"><span className="sr-only">Завантажую…</span>{[56, 40].map((h) => <div key={h} aria-hidden className="skeleton rounded-2xl" style={{ height: h * 4 }} />)}</div>
)

export function Empty({ title, children }: { title: string; children: ReactNode }) {
  return <div className="card py-8 text-center"><p className="h2">{title}</p><div className="mx-auto mt-1 max-w-xs text-muted">{children}</div></div>
}
export const Page = ({ title, action, children }: { title: string; action?: ReactNode; children: ReactNode }) => (
  <main className="pt-safe mx-auto max-w-lg px-4 pb-28">
    <div className="flex min-h-12 items-center justify-between gap-3"><h1 className="h1">{title}</h1>{action}</div>
    <div className="stagger mt-3 space-y-3">{children}</div>
  </main>
)
