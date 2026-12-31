import type { ReactNode } from 'react'
import { install, ios, iosSafari, useInstall } from './install-state.ts'
import { Icon, Sheet, type IconName } from './kit.tsx'

const Mark = ({ icon }: { icon: IconName }) => <span className="mx-0.5 inline-grid size-7 place-items-center rounded-lg bg-raised align-middle text-accent-text"><Icon name={icon} size={18} /></span>
const STEPS: ReactNode[] = ios
  ? [
      iosSafari
        ? <>Натисни <Mark icon="more" /> біля адреси, а тоді <Mark icon="share" /> <b>«Поділитися»</b>. На старіших iPhone <Mark icon="share" /> одразу внизу екрана.</>
        : <>Натисни <Mark icon="share" /> <b>«Поділитися»</b> біля адреси.</>,
      <>Прогорни список униз і вибери <Mark icon="homeAdd" /> <b>«На початковий екран»</b>.</>,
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
    <Sheet title="Встанови Dirty Gym" onClose={onClose}>
      {/* Відкривається сама, тому фокус не на кнопці */}
      <div className="space-y-4 outline-none" tabIndex={-1} data-autofocus>
        <div className="flex items-center gap-3"><img src="/icon-192.png" alt="" className="size-14 rounded-2xl" /><p className="text-muted">Відкривається з іконки на весь екран і працює в залі без інтернету.</p></div>
        {ready
          ? <button type="button" className="btn btn-main !min-h-14 w-full" onClick={() => void install().then(onClose)}>Встановити</button>
          : <>
              <Steps />
<p className="text-[14px] text-muted">{ios ? <>На iPhone браузер не вміє пропонувати це сам. Немає пункту «На початковий екран»? Відкрий {location.host} у Safari: з Telegram та інших додатків його часто не видно.</> : <>Немає такого пункту? Відкрий {location.host} у Chrome.</>}</p>
            </>}
        <button type="button" className="btn w-full" onClick={onClose}>{ready ? 'Пізніше' : 'Зрозуміло'}</button>
      </div>
    </Sheet>
  )
}
