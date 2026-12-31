import { useSyncExternalStore } from 'react'

interface InstallEvent extends Event { prompt(): Promise<unknown>; userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }> }

// Час, до якого додаток не пропонує встановлення сам. Лендінг і рядок у «Ще» лишаються завжди
const LATER_KEY = 'install-later'
const WEEK = 7 * 86_400_000
export const snoozed = () => Date.now() < Number(localStorage.getItem(LATER_KEY))
/** На тиждень, але не коротше за вже наявну відмову */
export const snooze = (ms = WEEK) => localStorage.setItem(LATER_KEY, String(Math.max(Date.now() + ms, Number(localStorage.getItem(LATER_KEY)))))

/** null — браузер ще не запропонував, 'done' — щойно встановлено */
type State = InstallEvent | 'done' | null
// Подія приходить один раз і може випередити React, тому ловимо її на рівні модуля
let state: State = null
const subs = new Set<() => void>()
const set = (s: State) => { state = s; subs.forEach((f) => f()) }
addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); set(e as InstallEvent) })
addEventListener('appinstalled', () => { snooze(100 * 365 * 86_400_000); set('done') })
export const useInstall = () => useSyncExternalStore((f) => (subs.add(f), () => void subs.delete(f)), () => state)

/** Системне вікно встановлення. Браузер дозволяє відкрити його лише з дотику людини й лише раз на подію. */
export async function install() {
  if (!state || state === 'done') return false
  const e = state
  await e.prompt()
  const { outcome } = await e.userChoice
  if (outcome === 'dismissed') snooze()
  if (state === e) set(null)
  return outcome === 'accepted'
}

const ua = navigator.userAgent
export const installed = () => matchMedia('(display-mode: standalone)').matches || (navigator as { standalone?: boolean }).standalone === true
// iPad видає себе за Mac, але має сенсорний екран
export const ios = /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1)
const android = /Android/.test(ua)
export const phone = ios || android
/** Браузер усередині Telegram, Instagram тощо: встановити звідти не можна */
export const embedded = android ? /; wv\)|Instagram|FBA[NV]|Telegram/.test(ua) : ios && (/Instagram|FBA[NV]|Line\//.test(ua) || !/Safari\//.test(ua))
/** Відкриває ту саму сторінку в Chrome; на iPhone такого способу немає */
export const chromeLink = () => `intent://${location.host}${location.pathname}#Intent;scheme=https;package=com.android.chrome;S.browser_fallback_url=${encodeURIComponent(location.href)};end`
/** Chrome, Firefox та Edge на iPhone тримають «Поділитися» біля адреси */
export const iosSafari = ios && !/CriOS|FxiOS|EdgiOS/.test(ua)
/** З iOS 26 «Поділитися» сховано під «•••» праворуч унизу, раніше кнопка стояла внизу посередині. Номер iOS у рядку браузера заморожено, тому дивимось на версію Safari. */
export const menuFirst = iosSafari && Number(/Version\/(\d+)/.exec(ua)?.[1]) >= 26
/** Лише на iPhone панель Safari внизу, на iPad вона вгорі */
export const barBelow = iosSafari && /iPhone/.test(ua)
