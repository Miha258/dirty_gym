import { useEffect, useRef, useState } from 'react'
import { useLocation } from 'react-router'
import { workouts } from '../db/repo.ts'
import { useSync } from '../sync/service.ts'
import { Icon, type IconName } from '../ui/kit.tsx'
import { by, LOGO } from '../ui/look.ts'
import { dropTips, setIntro, type Step, Tour, useIntro } from '../ui/tour.tsx'

const STEPS: Step[] = [
  { at: 'start', title: 'Почни тут', text: by('Прийшов у зал — натисни. Братва отримає', 'Прийшла в зал — натисни. Сестри отримають') + ' сповіщення, а ти записуватимеш підходи одним дотиком.' },
  { at: '/progress', title: 'Прогрес', text: `Графіки, рекорди та вага тіла. Видно, ${by('чи ростуть банки', 'як ти стаєш сильнішою')}.` },
  { at: '/history', title: 'Історія', text: 'Усі твої тренування з вагами й підходами.' },
  { at: '/bros', title: by('Братва', 'Сестринство'), text: by('Додай друзів', 'Додай подруг') + ' посиланням: побачиш, хто зараз у залі й хто тренується більше.' },
  { at: '/feed', title: 'Грязнульки', text: 'Викладай фото й відео гантелей та іншого заліза. ' + by('Братва оцінить і напише коментар.', 'Сестри оцінять і напишуть коментар.') },
  { at: '/more', title: 'Ще', text: 'Шаблони тренувань, свої вправи, тема. Там же можна переглянути ці підказки знову.' },
]
const POINTS: [IconName, string][] = [['today', 'Записуй підходи дотиком або голосом'], ['progress', 'Дивись, як ростуть ваги'], ['people', by('Клич братву в зал', 'Клич сестер у зал')]]

/** Вітання новій людині. Хто вже має тренування, його не побачить. */
export function Intro() {
  const phase = useIntro()
  const { pathname } = useLocation()
  const { lastSync } = useSync()
  const [touring, setTouring] = useState(false)
  useEffect(() => {
    if (phase !== 'unknown' || lastSync === null || pathname !== '/') return
    // Спершу людина закриває інші вікна, наприклад пропозицію встановити додаток
    const timer = setInterval(() => {
      if (document.querySelector('dialog[open]')) return
      clearInterval(timer)
      void workouts().then((w) => setIntro(w.length ? 'done' : 'show'))
    }, 300)
    return () => clearInterval(timer)
  }, [phase, lastSync, pathname])
  if (phase !== 'show' || pathname !== '/') return null
  const end = (skipped: boolean) => { if (skipped) dropTips(); setTouring(false); setIntro('done') }
  return touring ? <Tour steps={STEPS} onEnd={end} /> : <Welcome onStart={() => setTouring(true)} onSkip={() => end(true)} />
}

function Welcome({ onStart, onSkip }: { onStart: () => void; onSkip: () => void }) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => { const d = ref.current!; if (!d.open) d.showModal(); d.focus(); return () => d.close() }, [])
  return (
    <dialog ref={ref} tabIndex={-1} aria-label="Вітаємо в Dirty Gym" onCancel={(e) => { e.preventDefault(); onSkip() }} className="tour fixed inset-0 m-0 h-dvh max-h-none w-screen max-w-none overflow-y-auto bg-page p-0 text-ink outline-none">
      <div className="stagger pt-safe mx-auto flex min-h-dvh max-w-md flex-col justify-center gap-5 px-6 pb-[max(24px,var(--safe-bottom))]">
        <img src={LOGO} alt="" className="size-24" />
        <h2 className="text-[30px] leading-tight font-extrabold">{by('Хочеться побільше гарних грязнульок і великі банки?', 'Хочеться пружні сідниці й сильне гарне тіло?')}</h2>
        <p className="text-[18px] text-muted">Тоді ти в правильному місці! Наш додаток тобі в цьому допоможе. Тут ти знайдеш {by('свою братву', 'своє сестринство')}.</p>
        <ul className="space-y-3">{POINTS.map(([icon, text]) => <li key={icon} className="flex items-center gap-3 text-[17px]"><span className="grid size-11 flex-none place-items-center rounded-xl bg-raised text-accent-text"><Icon name={icon} /></span>{text}</li>)}</ul>
        <div className="space-y-1 pt-2">
          <button type="button" className="btn btn-main sheen !min-h-16 w-full text-lg" onClick={onStart}>Погнали!</button>
          <button type="button" className="min-h-12 w-full text-muted" onClick={onSkip}>Пропустити</button>
        </div>
      </div>
    </dialog>
  )
}
