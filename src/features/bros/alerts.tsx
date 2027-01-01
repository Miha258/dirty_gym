import { Link, useNavigate } from 'react-router'
import { Fragment, useState } from 'react'
import { time } from '../../ui/format.ts'
import { Sheet, useToast } from '../../ui/kit.tsx'
import { by } from '../../ui/look.ts'
import { answer, saveProfile, setGym, useBros } from './bros.ts'
import { confetti } from '../../ui/confetti.ts'
import { PlaceToggle, placeWanted, sendPlace } from './place.tsx'
import { Avatar } from './profile.tsx'
import { PushCard } from './push.tsx'
import { closeWorkout } from '../../db/repo.ts'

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
    if (e) { hide(); toast({ text: e, tone: 'bad' }) } else if (yes) toast({ text: `${bro.name} тепер у ${by('твоїй братві', 'твоєму сестринстві')}` })
  }
  return (
    <Sheet key={bro.id} title={`${bro.name} ${by('хоче в братву', 'хоче в сестринство')}`} onClose={hide}>
      {(bro.avatar || bro.bio) && <div className="mb-4 flex items-center gap-4"><Avatar name={bro.name} id={bro.id} avatar={bro.avatar} className="size-16 text-[24px]" />{bro.bio && <p className="min-w-0 flex-1 break-words">{bro.bio}</p>}</div>}
      <p className="text-muted">{SHARED}</p>
      <div className="mt-4 flex gap-2">
        <button type="button" className="btn flex-1" disabled={busy} onClick={() => void reply(false)}>Відхилити</button>
        <button type="button" className="btn btn-main flex-1" disabled={busy} onClick={() => void reply(true)}>Прийняти</button>
      </div>
    </Sheet>
  )
}
export const SHARED = `${by('Братва бачить, коли ти онлайн і коли в залі, скільки ти тренуєшся, твої найкращі силові та пости в «Грязнульках»', 'Сестри бачать, коли ти онлайн і коли в залі, скільки ти тренуєшся й твої найкращі силові')}. Вагу тіла — лише якщо додаси її до підсумку місяця, місце на карті — лише якщо ввімкнеш його.`

function NameSheet({ onClose }: { onClose: () => void }) {
  const [name, setName] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  return (
    <Sheet title="Як тебе називати?" onClose={onClose}>
      <form className="space-y-3" onSubmit={async (e) => { e.preventDefault(); setBusy(true); const err = await saveProfile({ name }); setBusy(false); if (err) setError(err); else onClose() }}>
        <p className="text-muted">Це ім’я {by('побачить братва', 'побачать сестри')}. Email не бачить ніхто.</p>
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

/** Почав тренування = прийшов у зал: братва отримує сповіщення. Запис підходів на сервер не чекає. */
export function useEnterGym() {
  const { data } = useBros()
  const toast = useToast()
  return async () => {
    if (data?.me.gym_since) return
    const e = await setGym(true)
    if (e) return void (data?.bros.length && toast({ text: `${by('Братва не отримала', 'Сестри не отримали')} сповіщення. ${e}`, tone: 'bad' }))
    const lost = placeWanted() ? await sendPlace() : null
    if (lost) toast({ text: `${by('Братва не бачить', 'Сестри не бачать')} тебе на карті. ${lost}`, tone: 'bad' })
  }
}
/** Вийшов із залу = тренування закінчено. Працює й без мережі: тоді позначка зникне сама за кілька годин. */
export function LeaveGym({ workoutId }: { workoutId: string }) {
  const { data } = useBros()
  const toast = useToast()
  const navigate = useNavigate()
  const [busy, setBusy] = useState(false)
  const leave = async () => {
    setBusy(true)
    const here = data?.me.gym_since
    const minutes = await closeWorkout(workoutId)
    if (minutes !== null) { confetti(); toast({ text: by('Гарно попрацював!', 'Гарно попрацювала!') }); void navigate(`/history/${workoutId}`) }
    const e = await setGym(false, minutes ?? undefined)
    if (e && here) toast({ text: `${by('Братва ще бачить', 'Сестри ще бачать')} тебе в залі. ${e}`, tone: 'bad' })
  }
  return <button type="button" data-tour="leave" className="btn flex-none !min-h-11" disabled={busy} onClick={() => void leave()}>Я {by('вийшов', 'вийшла')} із залу</button>
}
/** Жива крапка біля назви тренування: братва бачить, що ти в залі */
export const GymDot = () => useBros().data?.me.gym_since ? <span role="img" aria-label="Ти в залі" className="live-dot mr-2.5 flex-none" /> : null

/** Під кнопкою «Почати тренування» */
export function GymStatus() {
  const { data } = useBros()
  const toast = useToast()
  const [busy, setBusy] = useState(false)
  if (!data) return null
  const here = data.me.gym_since
  const others = data.bros.filter((b) => b.gym_since)
  const leave = async () => { setBusy(true); const e = await setGym(false); setBusy(false); if (e) toast({ text: e, tone: 'bad' }) }
  return (
    <>
      {!here && data.bros.length > 0 && <p className="!mt-2 text-center text-[14px] text-muted">{by('Братва отримає', 'Сестри отримають')} сповіщення, що ти в залі</p>}
      {(here || others.length > 0) && (
        <section className="card space-y-3" aria-label="Зал">
          {/* Буває, коли тренування закрилось саме або його видалили */}
          {here && <div className="flex items-center justify-between gap-3"><p><span className="live-dot mr-2.5" /><span className="font-semibold">Ти в залі</span> <span className="text-muted">з {time(here)}</span></p><button type="button" className="btn flex-none !min-h-11" disabled={busy} onClick={() => void leave()}>Я {by('вийшов', 'вийшла')}</button></div>}
          {others.length > 0 && <p className="text-[14px] text-muted">Зараз у залі: {others.map((b, i) => <Fragment key={b.id}>{i > 0 && ', '}<Link to={`/bros?person=${b.id}`} className="inline-block py-1 text-ink underline underline-offset-4">{b.name}</Link></Fragment>)}</p>}
        </section>
      )}
      <PlaceToggle />
      {data.bros.length > 0 && <PushCard quiet />}
    </>
  )
}
