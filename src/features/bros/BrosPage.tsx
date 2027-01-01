import { useCallback, useEffect, useState } from 'react'
import { useSearchParams } from 'react-router'
import { attempt } from '../../sync/service.ts'
import { api, ApiError } from '../../sync/api.ts'
import { kg, num, plural, time } from '../../ui/format.ts'
import { Empty, Icon, Page, Segmented, Sheet, useToast } from '../../ui/kit.tsx'
import { by } from '../../ui/look.ts'
import { SHARED } from './alerts.tsx'
import { answer, broLink, clearPendingBro, invite, type Near, pendingBro, requestBro, type Row, takeBroFromLink, useBros } from './bros.ts'
import { MonthSheet } from './MonthSheet.tsx'
import { PersonSheet } from './PersonSheet.tsx'
import { GEO, PlaceToggle } from './place.tsx'
import { Avatar, ProfileSheet, Seen } from './profile.tsx'
import { PushCard } from './push.tsx'

const FRIEND = by('другу', 'подрузі')

export function BrosPage() {
  const { data, offline } = useBros()
  const toast = useToast()
  const [params, setParams] = useSearchParams()
  const person = params.get('person')
  const show = (id: string | null) => setParams(id ? { person: id } : {}, { replace: true })
  const [tab, setTab] = useState<'people' | 'dashboard'>('people')
  const [sheet, setSheet] = useState<'nearby' | 'profile' | 'month' | null>(null)
  const [adding, setAdding] = useState(pendingBro)
  useEffect(() => {
    const onHash = () => { takeBroFromLink(); if (pendingBro()) setAdding(pendingBro()) }
    addEventListener('hashchange', onHash)
    return () => removeEventListener('hashchange', onHash)
  }, [])
  const run = async (fn: () => Promise<string | null>, done?: string) => { const e = await fn(); if (e) toast({ text: e, tone: 'bad' }); else if (done) toast({ text: done }) }
  const share = async () => {
    const url = broLink(data!.me.code)
    if (navigator.share) return void navigator.share({ title: 'Dirty Gym', text: by('Додавай мене в братву в Dirty Gym', 'Додавай мене в сестринство в Dirty Gym'), url }).catch(() => {})
    try { await navigator.clipboard.writeText(url); toast({ text: 'Посилання скопійовано. Надішли його ' + FRIEND }) } catch { prompt('Твоє посилання', url) }
  }
  return (
    <Page title={by('Братва', 'Сестринство')} action={data && <button type="button" className="flex min-h-12 max-w-44 items-center gap-2 text-muted" aria-label="Мій профіль" onClick={() => setSheet('profile')}><span className="truncate">{data.me.name ?? 'Впиши ім’я'}</span><Avatar name={data.me.name ?? '?'} id={data.me.id} avatar={data.me.avatar} /></button>}>
      {offline && <p role="status" className="text-warn">Немає зв’язку. {by('Братва', 'Сестринство')} працює лише з інтернетом.</p>}
      {!data ? !offline && <p className="py-6 text-center text-muted">Завантажую…</p> : (
        <>
          <div className="flex gap-2">
            <button type="button" className="btn btn-main flex-1 !gap-1.5 !px-1 text-[15px] whitespace-nowrap" onClick={() => void share()}><Icon name="plus" size={20} />{by('Додати братву', 'Додати сестер')}</button>
            <button type="button" className="btn flex-1 !gap-1.5 !px-1 text-[15px] whitespace-nowrap" onClick={() => setSheet('nearby')}><Icon name="people" size={20} />{by('Братва поруч', 'Сестри поруч')}</button>
          </div>
          <p className="text-[14px] text-muted">Надішли {FRIEND} посилання-запрошення або знайди тих, хто поруч у залі.</p>
          <button type="button" className="btn w-full" onClick={() => setSheet('month')}><Icon name="progress" size={20} />Мій місяць</button>
          <Segmented label="Розділ" value={tab} options={[['people', 'Люди'], ['dashboard', 'Дашборд']]} onChange={setTab} />
          {tab === 'dashboard' ? <Dashboard onOpen={show} /> : (
            <>
              {data.incoming.length > 0 && <section className="card !pb-1" aria-label="Заявки"><h2 className="h2">{by('Хочуть у братву', 'Хочуть у сестринство')}</h2><ul>{data.incoming.map((b) => (
                <li key={b.id} className="flex min-h-14 items-center gap-2 border-b border-line py-1 last:border-0"><Avatar name={b.name} id={b.id} avatar={b.avatar} /><span className="min-w-0 flex-1 truncate font-medium">{b.name}</span>
                  <button type="button" className="grid size-11 place-items-center text-muted" aria-label={`Відхилити: ${b.name}`} onClick={() => void run(() => answer(b.id, false))}><Icon name="close" size={20} /></button>
                  <button type="button" className="btn btn-main !px-3" onClick={() => void run(() => answer(b.id, true), `${b.name} тепер у ${by('твоїй братві', 'твоєму сестринстві')}`)}>Прийняти</button></li>))}</ul></section>}
              {data.bros.length ? <section className="card !py-1" aria-label={by('Моя братва', 'Моє сестринство')}><ul>{data.bros.map((b) => (
                <li key={b.id} className="border-b border-line last:border-0"><button type="button" className="flex min-h-14 w-full items-center gap-3 text-left" onClick={() => show(b.id)}>
                  <Avatar name={b.name} id={b.id} avatar={b.avatar} on={!!b.gym_since} online={b.online} /><span className="min-w-0 flex-1"><span className="block truncate font-medium">{b.name}</span><span className="block text-[14px]">{b.gym_since ? <><span className="text-good">у залі з {time(b.gym_since)}{b.place && ', є на карті'}</span>{b.online && <> · <Seen bro={b} /></>}</> : <Seen bro={b} />}</span></span><span className="-rotate-90 text-muted"><Icon name="chevron" size={20} /></span></button></li>))}</ul></section>
                : <Empty title={by('Братви ще немає', 'Сестер ще немає')}>Натисни «{by('Додати братву', 'Додати сестер')}» й надішли {FRIEND} посилання. {by('Він', 'Вона')} відкриє його, і ти отримаєш заявку.</Empty>}
              {data.outgoing.length > 0 && <section className="card !pb-1" aria-label="Надіслані заявки"><h2 className="text-[14px] text-muted">Ще не прийняли твою заявку</h2><ul>{data.outgoing.map((b) => (
                <li key={b.id} className="flex min-h-12 items-center gap-2 border-b border-line last:border-0"><span className="min-w-0 flex-1 truncate">{b.name}</span></li>))}</ul></section>}
              <PlaceToggle />
              <PushCard />
            </>
          )}
          {sheet === 'nearby' && <NearbySheet onClose={() => setSheet(null)} />}
          {sheet === 'profile' && <ProfileSheet onClose={() => setSheet(null)} />}
          {sheet === 'month' && <MonthSheet onClose={() => setSheet(null)} />}
          {person && <PersonSheet id={person} onClose={() => show(null)} />}
          {adding && <AddSheet code={adding} onClose={() => { clearPendingBro(); setAdding(null) }} />}
        </>
      )}
    </Page>
  )
}

function AddSheet({ code, onClose }: { code: string; onClose: () => void }) {
  const toast = useToast()
  const [who, setWho] = useState<{ name: string; me: boolean } | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  useEffect(() => { void attempt(async () => setWho(await invite(code))).then(setError) }, [code])
  if (who?.me) return <Sheet title="Це твоє посилання" onClose={onClose}><p className="text-muted">Надішли його {FRIEND}, щоб {by('він тебе додав', 'вона тебе додала')}.</p><button type="button" className="btn mt-4 w-full" onClick={onClose}>Зрозуміло</button></Sheet>
  return (
    <Sheet title={who ? `Додати ${who.name} ${by('в братву', 'в сестринство')}?` : by('Запрошення в братву', 'Запрошення в сестринство')} onClose={onClose}>
      {error ? <p role="alert" className="text-bad">{error}</p> : <p className="text-muted">{who ? SHARED : 'Завантажую…'}</p>}
      <button type="button" className="btn btn-main mt-4 w-full" disabled={!who || busy} onClick={async () => { setBusy(true); const e = await requestBro({ code }); setBusy(false); if (e) return setError(e); toast({ text: `Заявку надіслано. ${who!.name} має її прийняти` }); onClose() }}>Надіслати заявку</button>
    </Sheet>
  )
}

function NearbySheet({ onClose }: { onClose: () => void }) {
  const toast = useToast()
  const [people, setPeople] = useState<Near[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [reload, setReload] = useState(0)
  useEffect(() => {
    if (!navigator.geolocation) return setError('Цей браузер не вміє визначати місце')
    let here: { lat: number; lon: number } | null = null
    let live = true
    const send = async () => {
      if (!here || document.visibilityState !== 'visible') return
      const e = await attempt(async () => { const r = await api<{ people: Near[] }>('POST', '/bros/nearby', here); if (live) setPeople(r.people) })
      if (live) setError(e)
    }
    const watch = navigator.geolocation.watchPosition(
      (p) => { const first = !here; here = { lat: p.coords.latitude, lon: p.coords.longitude }; if (first) void send() },
      (e) => { if (live && !here) setError(GEO[e.code]) }, { enableHighAccuracy: true, timeout: 20_000, maximumAge: 60_000 })
    const timer = setInterval(() => void send(), 5000)
    return () => { live = false; clearInterval(timer); navigator.geolocation.clearWatch(watch); if (here) void api('DELETE', '/bros/nearby/me').catch(() => {}) }
  }, [reload])
  return (
    <Sheet title={by('Братва поруч', 'Сестри поруч')} onClose={onClose}>
      <p className="text-muted">Нехай {by('друг', 'подруга')} теж відкриє цей екран. Ви бачите одне одного, лише поки він відкритий в обох.</p>
      {error ? <><p role="alert" className="mt-4 text-bad">{error}</p><button type="button" className="btn mt-3 w-full" onClick={() => { setError(null); setReload(reload + 1) }}>Спробувати ще</button></>
        : !people?.length ? <p role="status" className="py-8 text-center text-muted">{people ? 'Поки нікого. Шукаю далі…' : 'Визначаю місце…'}</p>
        : <ul className="mt-3">{people.map((p) => (
          <li key={p.id} className="flex min-h-14 items-center gap-3 border-t border-line first:border-0"><Avatar name={p.name} /><span className="min-w-0 flex-1 truncate font-medium">{p.name}</span>
            {p.status === 'accepted' ? <span className="text-[14px] text-muted">{by('у братві', 'у сестринстві')}</span> : p.status === 'sent' ? <span className="text-[14px] text-muted">заявку надіслано</span>
              : <button type="button" className="btn btn-main !px-3" onClick={async () => { const e = p.status === 'incoming' ? await answer(p.id, true) : await requestBro({ nearby: p.id }); if (e) toast({ text: e, tone: 'bad' }); else setPeople(people.map((x) => (x.id === p.id ? { ...x, status: p.status === 'incoming' ? 'accepted' : 'sent' } : x))) }}>{p.status === 'incoming' ? 'Прийняти' : 'Додати'}</button>}</li>))}</ul>}
    </Sheet>
  )
}

function Dashboard({ onOpen }: { onOpen: (id: string) => void }) {
  const [days, setDays] = useState<'7' | '30'>('7')
  const [metric, setMetric] = useState<'workouts' | 'tonnage'>('workouts')
  const [state, setState] = useState<{ days: string; people: Row[] } | null>(null)
  const [error, setError] = useState(false)
  const load = useCallback(async () => { try { const { people } = await api<{ people: Row[] }>('GET', `/bros/dashboard?days=${days}`); setState({ days, people }); setError(false) } catch (e) { setError(!(e instanceof ApiError) || e.status >= 400) } }, [days])
  useEffect(() => { void load() }, [load])
  const people = state?.days === days ? state.people : null
  const ranked = people && [...people].sort((a, b) => b[metric] - a[metric] || a.name.localeCompare(b.name, 'uk'))
  const max = Math.max(1, ...(ranked ?? []).map((p) => p[metric]))
  return (
    <>
      <Segmented label="Період" value={days} options={[['7', '7 днів'], ['30', '30 днів']]} onChange={setDays} />
      <section className="card space-y-3">
        <Segmented label="Показник" value={metric} options={[['workouts', 'Тренування'], ['tonnage', 'Тоннаж']]} onChange={setMetric} />
        {!ranked ? <p className="py-6 text-center text-muted">{error ? 'Не вдалося завантажити дашборд.' : 'Завантажую…'}</p> : (
          <ol aria-label={by('Статистика братви', 'Статистика сестер')}>{ranked.map((p) => (
            <li key={p.id} className="border-t border-line first:border-0"><button type="button" className="block w-full py-3 text-left" onClick={() => onOpen(p.id)}>
              <span className="flex items-baseline gap-2"><span className="w-6 flex-none font-bold text-muted tabular-nums">{ranked.findIndex((x) => x[metric] === p[metric]) + 1}</span>
                <span className="min-w-0 flex-1 font-semibold break-words">{p.name}{p.me && ' (ти)'}</span><span className="font-bold tabular-nums">{metric === 'tonnage' ? kg(p.tonnage) : num(p.workouts)}</span></span>
              <span className="mt-1.5 ml-8 block h-2"><span className="block h-full rounded-r bg-[var(--series-1)]" style={{ width: `${(p[metric] / max) * 100}%` }} /></span></button></li>))}</ol>)}
      </section>
      <p className="text-[14px] text-muted">{metric === 'tonnage' ? 'Тоннаж рахуємо лише з вагою снаряда.' : 'Торкнись людини, щоб побачити її силові.'}{ranked?.length === 1 && ` Поки тут лише ти: додай ${by('братву', 'сестер')}.`}{ranked && ranked.length > 1 && ` Разом: ${plural(ranked.reduce((a, p) => a + p.workouts, 0), 'тренування', 'тренування', 'тренувань')}.`}</p>
    </>
  )
}
