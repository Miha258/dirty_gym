import { useEffect, useState } from 'react'
import { useLocation } from 'react-router'
import { activeWorkout } from '../db/repo.ts'
import { install, installed, ios, phone, snooze, snoozed, useInstall } from './install-state.ts'
import { Icon, Sheet } from './kit.tsx'
import { Steps } from './steps.tsx'

function InstallSheet({ onClose }: { onClose: () => void }) {
  const state = useInstall()
  const ready = state !== null && state !== 'done'
  return (
    <Sheet title="Встанови Dirty Gym" onClose={onClose}>
      {/* Відкривається сама, тому фокус не на кнопці */}
      <div className="space-y-4 outline-none" tabIndex={-1} data-autofocus>
        <div className="flex items-center gap-3"><img src="/icon-192.png" alt="" className="size-14 rounded-2xl" /><p className="text-muted">Відкривається з іконки на весь екран і працює в залі без інтернету.</p></div>
        {ready
          ? <button type="button" className="btn btn-main !min-h-14 w-full" onClick={() => void install().then(onClose)}>Встановити</button>
          : <>
              <Steps />
              <p className="text-[14px] text-muted">Немає такого пункту? Відкрий {location.host} у {ios ? 'Safari' : 'Chrome'}.{ios && ' Встанови до першого тренування: записи з браузера в додаток переходять лише через акаунт.'}</p>
            </>}
        <button type="button" className="btn w-full" onClick={onClose}>{ready ? 'Пізніше' : 'Зрозуміло'}</button>
      </div>
    </Sheet>
  )
}

/** Для тих, хто прийшов одразу в /app, повз лендінг. Лише на телефоні, на головному екрані й не посеред тренування. */
export function InstallOffer() {
  const { pathname } = useLocation()
  const [open, setOpen] = useState(false)
  useEffect(() => {
    if (!phone || installed() || pathname !== '/' || snoozed()) return
    let live = true
    void activeWorkout().then((w) => { if (live && !w) setOpen(true) })
    return () => { live = false }
  }, [pathname])
  return open ? <InstallSheet onClose={() => { snooze(); setOpen(false) }} /> : null
}

export function InstallRow({ className }: { className: string }) {
  const state = useInstall()
  const [open, setOpen] = useState(false)
  if (installed() || state === 'done' || (!phone && !state)) return null
  return <><button type="button" className={`${className} w-full`} onClick={() => setOpen(true)}>Встановити додаток<Icon name="down" size={20} /></button>{open && <InstallSheet onClose={() => setOpen(false)} />}</>
}
