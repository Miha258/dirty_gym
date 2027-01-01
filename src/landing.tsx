import { StrictMode, useEffect, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { BASE } from './base.ts'
import { chromeLink, embedded, install, ios, phone, snooze, useInstall } from './ui/install-state.ts'
import { InstallSheet, Steps } from './ui/install-sheet.tsx'
import { Icon } from './ui/kit.tsx'
import { by, LOGO, sex } from './ui/look.ts'
import { AskSex, SexSwitch } from './ui/sex.tsx'
import { useUpdate } from './ui/update.ts'

const SHOT = by('/landing/today.webp', '/her/today.webp')
const FEATURES = [
  ['today', 'Підхід одним дотиком', 'Вага й повторення вже підставлені. Можна й голосом: «80 на 10».'],
  ['up', 'Підказує робочу вагу', 'Дивиться на минулі тренування й каже, коли додати.'],
  ['people', by('Братва в курсі', 'Сестри в курсі'), 'Друзі бачать, що ти в залі, твої рекорди й підсумок місяця.'],
] as const

function Install() {
  const state = useInstall()
  // Android надсилає пропозицію із запізненням; одразу показувати інструкцію означало б смикати екран
  const [waited, setWaited] = useState(ios || embedded)
  const [copied, setCopied] = useState(false)
  useEffect(() => { const t = setTimeout(() => setWaited(true), 3000); return () => clearTimeout(t) }, [])
  // Вибрав браузер: у додатку тиждень не перепитуємо
  const open = (main: boolean) => <a href={BASE} className={`btn w-full ${main ? 'btn-main !min-h-14' : ''}`} onClick={() => snooze()}>Відкрити в браузері</a>
  if (state === 'done') return <div role="status" className="card space-y-1"><p className="h2">Встановлено</p><p className="text-muted">Відкрий Dirty Gym з іконки {phone ? 'на головному екрані' : 'серед програм'}.</p></div>
  if (embedded) return (
    <div className="space-y-3">
      <div className="card space-y-3"><p className="h2">Звідси встановити не вийде</p><p className="text-muted">Це вбудований браузер іншого додатка. {ios ? 'Відкрий сторінку в Safari: меню «•••» → «Відкрити в браузері», або встав посилання вручну.' : 'Відкрий сторінку в Chrome.'}</p>
        {ios ? <button type="button" className="btn btn-main w-full" onClick={() => void navigator.clipboard?.writeText(location.origin).then(() => setCopied(true), () => {})}>{copied ? 'Скопійовано' : 'Скопіювати посилання'}</button>
          : <a href={chromeLink()} className="btn btn-main !min-h-14 w-full">Відкрити в Chrome</a>}</div>
      {open(false)}
    </div>
  )
  if (state) return <div className="space-y-3"><button type="button" className="btn btn-main !min-h-14 w-full" onClick={() => void install()}><Icon name="down" />Встановити додаток</button>{open(false)}</div>
  if (!phone) return <div className="space-y-3">{open(true)}{waited && <p className="text-[14px] text-muted">Не бачиш кнопки встановлення? Можливо, додаток уже встановлено: шукай Dirty Gym серед програм або іконку праворуч в адресному рядку Chrome. На телефоні відкрий {location.host}.</p>}</div>
  return (
    <div className="space-y-3">
      <section className="card space-y-3" aria-label="Як встановити">{waited ? <><h2 className="h2">Встанови на телефон</h2><Steps />{!ios && <p className="text-[14px] text-muted">Уже встановлено? Відкрий з іконки на головному екрані.</p>}</> : <p role="status" className="py-3 text-center text-muted">Готую встановлення…</p>}</section>
      {open(false)}
    </div>
  )
}

function Landing() {
  useUpdate(true)
  // Щойно браузер дозволив встановлення, пропонуємо самі. Системне вікно він відкриє лише після дотику.
  // iPhone такого дозволу не дає ніколи, тому там одразу показуємо кроки.
  const state = useInstall()
  const [closed, setClosed] = useState(false)
  return (
    <main className="pt-safe mx-auto max-w-lg px-5 pb-12 md:grid md:min-h-dvh md:max-w-4xl md:grid-cols-[1fr_300px] md:items-center md:gap-16">
      <div>
        <div className="flex items-center justify-between gap-3 pt-3"><p className="flex items-center gap-3 text-[17px] font-bold"><img src={LOGO} alt="" className="size-11" />Dirty Gym</p><div className="w-44"><SexSwitch /></div></div>
        <h1 className="h1 mt-7 !text-[34px] !leading-[1.12] tracking-tight">{by('Щоденник силових для тебе і братви', 'Щоденник тренувань для тебе і твоїх сестер')}</h1>
        <p className="mt-3 text-[17px] text-muted">Відкривається з іконки, працює в залі без інтернету.</p>
        <div className="mt-6"><Install /></div>
        <img src={SHOT} width="780" height="1500" alt="Екран тренування: рекомендована вага й записані підходи" className="mx-auto mt-9 w-[270px] rounded-[28px] border border-line md:hidden" />
        <ul className="mt-9 space-y-5">{FEATURES.map(([icon, title, text]) => <li key={title} className="flex gap-4"><span className="mt-0.5 text-accent-text"><Icon name={icon} /></span><span><span className="h2 block">{title}</span><span className="text-muted">{text}</span></span></li>)}</ul>
      </div>
      <img src={SHOT} width="780" height="1500" alt="" className="hidden w-full rounded-[28px] border border-line md:block" />
      {(state || ios) && state !== 'done' && !embedded && !closed && <InstallSheet onClose={() => setClosed(true)} />}
    </main>
  )
}

export const start = (root: HTMLElement) => createRoot(root).render(<StrictMode>{sex ? <Landing /> : <AskSex />}</StrictMode>)
