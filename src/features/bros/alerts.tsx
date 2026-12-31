import { useNavigate } from 'react-router'
import { useState } from 'react'
import { time } from '../../ui/format.ts'
import { Sheet, useToast } from '../../ui/kit.tsx'
import { answer, type Bro, rename, setGym, useBros } from './bros.ts'
import { confetti } from '../../ui/confetti.ts'
import { PushCard } from './push.tsx'
import { activeWorkout, closeWorkout } from '../../db/repo.ts'

/** Заявка з'являється поверх будь-якого екрана. Закрити хрестиком = вирішити пізніше у «Братві». */
export function RequestAlert() {
  const { data } = useBros()
  const [later, setLater] = useState<string[]>([])
  const toast = useToast()
  const [busy, setBusy] = useState(false)
  const bro = data?.incoming.find((b) => !later.includes(b.id))
  if (!data || !bro) return null
  const hide = () => setLater([...later, bro.id])
  const reply = async (yes: boolean) => {
    setBusy(true)
    const e = await answer(bro.id, yes)
    setBusy(false)
    if (e) { hide(); toast({ text: e, tone: 'bad' }) } else if (yes) toast({ text: `${bro.name} тепер у твоїй братві` })
  }
  return (
    <Sheet key={bro.id} title={`${bro.name} хоче в братву`} onClose={hide}>
      <p className="text-muted">{SHARED}</p>
      <div className="mt-4 flex gap-2">
        <button type="button" className="btn flex-1" disabled={busy} onClick={() => void reply(false)}>Відхилити</button>
        <button type="button" className="btn btn-main flex-1" disabled={busy} onClick={() => void reply(true)}>Прийняти</button>
      </div>
    </Sheet>
  )
}
export const SHARED = 'Братва бачить, коли ти в залі, скільки ти тренуєшся, твої найкращі силові та пости в «Грязнульках». Вагу тіла — лише якщо додаси її до підсумку місяця.'

export function NameSheet({ value = '', onClose }: { value?: string; onClose: () => void }) {
  const [name, setName] = useState(value)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  return (
    <Sheet title="Як тебе називати?" onClose={onClose}>
      <form className="space-y-3" onSubmit={async (e) => { e.preventDefault(); setBusy(true); const err = await rename(name); setBusy(false); if (err) setError(err); else onClose() }}>
        <p className="text-muted">Це ім’я побачить братва. Email не бачить ніхто.</p>
        <input data-autofocus className="field" placeholder="Ім’я або кличка" aria-label="Ім’я" autoComplete="nickname" maxLength={30} value={name} onChange={(e) => setName(e.target.value)} />
        {error && <p role="alert" className="text-bad">{error}</p>}
        <button className="btn btn-main w-full" disabled={busy || name.trim().length < 2}>Зберегти</button>
      </form>
    </Sheet>
  )
}
export function AskName() {
  const { data } = useBros()
  const [later, setLater] = useState(false)
  return data && !data.me.name && !later ? <NameSheet onClose={() => setLater(true)} /> : null
}

const list = (b: Bro[]) => b.map((x) => x.name).join(', ')
/** Вийшов із залу — тренування теж закінчено, окремої кнопки для цього немає */
function useGym() {
  const { data } = useBros()
  const toast = useToast()
  const navigate = useNavigate()
  const [busy, setBusy] = useState(false)
  if (!data) return null
  const here = data.me.gym_since
  const toggle = async () => {
    setBusy(true)
    const e = await setGym(!here)
    setBusy(false)
    toast(e ? { text: e, tone: 'bad' } : { text: here ? 'Гарно попрацював!' : data.bros.length ? 'Братва знає, що ти в залі' : 'Ти в залі. Додай братву, щоб вона про це дізналась' })
    const w = here ? await activeWorkout() : null
    if (w && (await closeWorkout(w.id))) { confetti(); void navigate(`/history/${w.id}`) }
  }
  return { data, here, busy, toggle }
}
/** На екрані тренування, у заголовку */
export function GymButton() {
  const gym = useGym()
  return gym && <button type="button" className={`btn flex-none !min-h-11 ${gym.here ? '' : 'btn-main'}`} disabled={gym.busy} onClick={() => void gym.toggle()}>{gym.here ? 'Я вийшов із залу' : 'Я в залі!'}</button>
}
export function GymCard() {
  const gym = useGym()
  if (!gym) return null
  const { data, here, busy, toggle } = gym
  const others = data.bros.filter((b) => b.gym_since)
  return (
    <>
      <section className="card space-y-3" aria-label="Зал">
        {here && <p className="rise"><span className="live-dot mr-2.5" /><span className="font-semibold">Ти в залі</span> <span className="text-muted">з {time(here)}</span></p>}
        <button type="button" className="btn !min-h-14 w-full text-lg" disabled={busy} onClick={() => void toggle()}>{here ? 'Я вийшов із залу' : 'Я в залі!'}</button>
        {!here && data.bros.length > 0 && <p className="text-center text-[14px] text-muted">Братва отримає сповіщення</p>}
        {others.length > 0 && <p className="text-[14px] text-muted">Зараз у залі: <span className="text-ink">{list(others)}</span></p>}
      </section>
      {data.bros.length > 0 && <PushCard quiet />}
    </>
  )
}
