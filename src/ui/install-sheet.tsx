import { install, ios, steps, useInstall } from './install-state.ts'
import { Sheet } from './kit.tsx'

export const Steps = () => (
  <ol className="space-y-3 text-left">{steps.map((s, i) => <li key={s} className="flex gap-3"><span className="grid size-7 flex-none place-items-center rounded-full bg-raised text-[14px] font-bold">{i + 1}</span><span className="pt-0.5">{s}</span></li>)}</ol>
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
              <p className="text-[14px] text-muted">Немає такого пункту? Відкрий {location.host} у {ios ? 'Safari' : 'Chrome'}.{ios && ' Встанови до першого тренування: записи з браузера в додаток переходять лише через акаунт.'}</p>
            </>}
        <button type="button" className="btn w-full" onClick={onClose}>{ready ? 'Пізніше' : 'Зрозуміло'}</button>
      </div>
    </Sheet>
  )
}
