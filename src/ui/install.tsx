import { useEffect, useState, useSyncExternalStore } from 'react'
import { useLocation } from 'react-router'
import { activeWorkout } from '../db/repo.ts'
import { Icon, Sheet } from './kit.tsx'

interface InstallEvent extends Event { prompt(): Promise<unknown>; userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }> }

// Час, до якого не пропонуємо самі. Рядок у «Ще» лишається завжди
const LATER_KEY = 'install-later'
const WEEK = 7 * 86_400_000
const snooze = (ms: number) => localStorage.setItem(LATER_KEY, String(Date.now() + ms))

// Подія приходить один раз і може випередити React, тому ловимо її на рівні модуля
let event: InstallEvent | null = null
const subs = new Set<() => void>()
const setEvent = (e: InstallEvent | null) => { event = e; subs.forEach((f) => f()) }
addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); setEvent(e as InstallEvent) })
addEventListener('appinstalled', () => { snooze(100 * 365 * 86_400_000); setEvent(null) })
const useInstallEvent = () => useSyncExternalStore((f) => (subs.add(f), () => void subs.delete(f)), () => event)

export const installed = () => matchMedia('(display-mode: standalone)').matches || (navigator as { standalone?: boolean }).standalone === true
// iPad видає себе за Mac, але має сенсорний екран
export const ios = /iPhone|iPad|iPod/.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1)
const phone = ios || /Android/.test(navigator.userAgent)

function InstallSheet({ onClose }: { onClose: () => void }) {
  const ready = useInstallEvent()
  const install = async () => {
    if (!ready) return
    await ready.prompt()
    if ((await ready.userChoice).outcome === 'dismissed') snooze(WEEK)
    setEvent(null)
    onClose()
  }
  const steps = ios
    ? ['Натисни «Поділитися»: квадрат зі стрілкою вгору. Якщо його не видно, спершу «•••».', 'Вибери «На початковий екран».', 'Натисни «Додати».']
    : ['Відкрий меню браузера «⋮».', 'Вибери «Встановити додаток» або «Додати на головний екран».']
  return (
    <Sheet title="Встанови Dirty Gym" onClose={onClose}>
      {/* Відкривається сама, тому фокус не на кнопці */}
      <div className="space-y-4 outline-none" tabIndex={-1} data-autofocus>
        <div className="flex items-center gap-3"><img src="/icon-192.png" alt="" className="size-14 rounded-2xl" /><p className="text-muted">Відкривається з іконки на весь екран і працює в залі без інтернету.</p></div>
        {ready
          ? <button type="button" className="btn btn-main !min-h-14 w-full" onClick={() => void install()}>Встановити</button>
          : <>
              <ol className="space-y-3">{steps.map((s, i) => <li key={s} className="flex gap-3"><span className="grid size-7 flex-none place-items-center rounded-full bg-raised text-[14px] font-bold">{i + 1}</span><span className="pt-0.5">{s}</span></li>)}</ol>
              <p className="text-[14px] text-muted">Немає такого пункту? Відкрий {location.host} у {ios ? 'Safari' : 'Chrome'}.{ios && ' Встанови до першого тренування: записи з браузера в додаток переходять лише через акаунт.'}</p>
            </>}
        <button type="button" className="btn w-full" onClick={onClose}>{ready ? 'Пізніше' : 'Зрозуміло'}</button>
      </div>
    </Sheet>
  )
}

/** Сама пропонує встановлення на телефоні. Лише на головному екрані й не посеред тренування. */
export function InstallOffer() {
  const { pathname } = useLocation()
  const [open, setOpen] = useState(false)
  useEffect(() => {
    if (!phone || installed() || pathname !== '/' || Date.now() < Number(localStorage.getItem(LATER_KEY))) return
    let live = true
    void activeWorkout().then((w) => { if (live && !w) setOpen(true) })
    return () => { live = false }
  }, [pathname])
  return open ? <InstallSheet onClose={() => { snooze(Math.max(WEEK, Number(localStorage.getItem(LATER_KEY)) - Date.now())); setOpen(false) }} /> : null
}

export function InstallRow({ className }: { className: string }) {
  const ready = useInstallEvent()
  const [open, setOpen] = useState(false)
  if (installed() || (!phone && !ready)) return null
  return <><button type="button" className={`${className} w-full`} onClick={() => setOpen(true)}>Встановити додаток<Icon name="down" size={20} /></button>{open && <InstallSheet onClose={() => setOpen(false)} />}</>
}
