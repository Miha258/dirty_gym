import { useEffect, useState } from 'react'
import { useLocation } from 'react-router'
import { activeWorkout } from '../db/repo.ts'
import { installed, phone, snooze, snoozed, useInstall } from './install-state.ts'
import { InstallSheet } from './install-sheet.tsx'
import { Icon } from './kit.tsx'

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
