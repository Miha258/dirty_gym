import type { ReactNode } from 'react'
import { barBelow, install, ios, menuFirst, useInstall } from './install-state.ts'
import { APP_ICON } from './look.ts'
import { Icon, Sheet, type IconName } from './kit.tsx'

const Mark = ({ icon }: { icon: IconName }) => <span className="mx-0.5 inline-grid size-7 place-items-center rounded-lg bg-raised align-middle text-accent-text"><Icon name={icon} size={18} /></span>
const STEPS: ReactNode[] = ios
  ? [
      menuFirst
        ? <>Натисни <Mark icon="more" /> {barBelow ? 'праворуч унизу екрана' : 'біля адреси'}, а тоді <Mark icon="share" /> <b>«Поділитися»</b>.</>
        : <>Натисни <Mark icon="share" /> <b>«Поділитися»</b> {barBelow ? 'внизу екрана' : 'біля адреси'}.</>,
      <>Прогорни список униз і вибери <Mark icon="homeAdd" /> <b>«На початковий екран»</b>. Не видно? Розгорни список стрілкою <Mark icon="chevron" />.</>,
      <>Натисни <b>«Додати»</b>. Іконка DG з’явиться серед додатків.</>,
    ]
  : [<>Відкрий меню браузера <b>«⋮»</b>.</>, <>Вибери <b>«Встановити додаток»</b> або <b>«Додати на головний екран»</b>.</>]
export const Steps = () => (
  <ol className="space-y-3 text-left">{STEPS.map((s, i) => <li key={i} className="flex gap-3"><span className="grid size-7 flex-none place-items-center rounded-full bg-raised text-[14px] font-bold">{i + 1}</span><span className="pt-0.5">{s}</span></li>)}</ol>
)

export function InstallSheet({ onClose }: { onClose: () => void }) {
  const state = useInstall()
  const ready = state !== null && state !== 'done'
  return (
    <Sheet title={ios ? 'Встанови за 3 кроки' : 'Встанови Dirty Gym'} onClose={onClose}>
      {/* Відкривається сама, тому фокус не на кнопці */}
      <div className="space-y-4 outline-none" tabIndex={-1} data-autofocus>
        {!ios && <div className="flex items-center gap-3"><img src={APP_ICON} alt="" className="size-14 rounded-2xl" /><p className="text-muted">Відкривається з іконки на весь екран і працює в залі без інтернету.</p></div>}
        {ready
          ? <button type="button" className="btn btn-main !min-h-14 w-full" onClick={() => void install().then(onClose)}>Встановити</button>
          : <>
              <Steps />
<p className="text-[14px] text-muted">{ios ? <>Кнопки «Завантажити» на iPhone не буває: іконку додають саме так. Немає пункту «На початковий екран»? Відкрий {location.host} у Safari, а не з Telegram.</> : <>Немає такого пункту? Відкрий {location.host} у Chrome.</>}</p>
            </>}
        {ios && barBelow
          ? <>
              <button type="button" className="min-h-11 text-muted underline underline-offset-4" onClick={onClose}>Не зараз</button>
              {/* Стрілка стоїть точно над кнопкою Safari */}
              <p className={`flex font-bold text-accent-text ${menuFirst ? 'items-end justify-end gap-2 pr-[calc(15vw-36px)]' : 'flex-col items-center'}`}>Почни тут<span className="point-down"><Icon name="down" size={32} /></span></p>
            </>
          : <button type="button" className="btn w-full" onClick={onClose}>{ready ? 'Пізніше' : 'Зрозуміло'}</button>}
      </div>
    </Sheet>
  )
}
