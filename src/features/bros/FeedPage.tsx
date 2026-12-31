import { useCallback, useEffect, useRef, useState } from 'react'
import { Link } from 'react-router'
import { api } from '../../sync/api.ts'
import { attempt, useSync } from '../../sync/service.ts'
import { ago, kg, num, plural, setLabel } from '../../ui/format.ts'
import { Empty, Icon, Page } from '../../ui/kit.tsx'
import { DirtTabs } from '../shared.tsx'
import { type FeedExercise, type FeedItem, useBros } from './bros.ts'
import { MonthSheet } from './MonthSheet.tsx'
import { Avatar, monthName, PersonSheet, PostView } from './PersonSheet.tsx'

const SHOWN = 3
const load = (before?: string) => api<{ items: FeedItem[]; next: string | null }>('GET', `/bros/feed${before ? `?${new URLSearchParams({ before })}` : ''}`)

/** Результати тренувань братви та підсумки місяців, від нових до старих */
export function FeedPage() {
  const { data } = useBros()
  const { lastSync } = useSync()
  const [feed, setFeed] = useState<{ items: FeedItem[]; next: string | null } | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [person, setPerson] = useState<string | null>(null)
  const [posting, setPosting] = useState(false)
  const turn = useRef(0)
  const posted = data?.me.posted_at
  const bros = data?.bros.length
  const refresh = useCallback(async () => {
    const mine = ++turn.current
    setError(await attempt(async () => { const f = await load(); if (mine === turn.current) setFeed(f) }))
  }, [])
  // lastSync: щойно завершене тренування з'являється, коли доїде до сервера
  useEffect(() => { void refresh() }, [refresh, lastSync, posted, bros])
  useEffect(() => {
    const show = () => void (document.visibilityState === 'visible' && refresh())
    document.addEventListener('visibilitychange', show)
    return () => document.removeEventListener('visibilitychange', show)
  }, [refresh])
  const more = async () => {
    const mine = turn.current
    setBusy(true)
    setError(await attempt(async () => { const f = await load(feed!.next!); if (mine === turn.current) setFeed({ items: [...feed!.items, ...f.items], next: f.next }) }))
    setBusy(false)
  }
  return (
    <Page title="Грязь">
      <DirtTabs value="feed" />
      <button type="button" className="btn w-full" disabled={!data} onClick={() => setPosting(true)}><Icon name="share" size={20} />Поділитися місяцем</button>
      {error && <p role="status" className="text-warn">{feed ? error : 'Стрічка недоступна: немає зв’язку із сервером.'}</p>}
      {!feed ? !error && <p className="py-6 text-center text-muted">Завантажую…</p> : !feed.items.length ? <Empty title="Стрічка порожня">Тут з’являться завершені тренування: твої та братви.</Empty> : (
        <ul aria-label="Стрічка" className="space-y-3">{feed.items.map((i) => <li key={i.key}><Card item={i} onPerson={() => setPerson(i.user_id)} /></li>)}</ul>
      )}
      {feed?.next && <button type="button" className="btn w-full" disabled={busy} onClick={() => void more()}>Показати ще</button>}
      {bros === 0 && <p className="text-[14px] text-muted">Поки тут лише твої результати. <Link to="/bros" className="text-ink underline underline-offset-4">Додай братву</Link></p>}
      {posting && <MonthSheet onClose={() => setPosting(false)} />}
      {person && <PersonSheet id={person} onClose={() => setPerson(null)} />}
    </Page>
  )
}

function Card({ item, onPerson }: { item: FeedItem; onPerson: () => void }) {
  return (
    <article className="card" aria-label={`${item.name}: ${item.kind === 'month' ? 'підсумок місяця' : item.data.name}`}>
      <button type="button" className="flex min-h-11 w-full items-center gap-3 text-left" onClick={onPerson}>
        <Avatar name={item.name} />
        <span className="min-w-0 flex-1"><span className="block truncate font-semibold">{item.name}{item.me && ' (ти)'}</span><span className="block text-[14px] text-muted">{ago(item.at)}</span></span>
      </button>
      {item.kind === 'month' ? <><h2 className="h2 mt-3">Підсумок: {monthName(item.data.month)}</h2><div className="mt-1"><PostView post={item.data} /></div></> : <Workout w={item.data} />}
    </article>
  )
}

function Workout({ w }: { w: Extract<FeedItem, { kind: 'workout' }>['data'] }) {
  const [all, setAll] = useState(false)
  const records = w.exercises.filter((e) => e.record)
  // Рекорди вгорі, щоб не сховалися під «ще»
  const list = [...records, ...w.exercises.filter((e) => !e.record)]
  const facts = [plural(w.sets, 'підхід', 'підходи', 'підходів'), ...(w.tonnage ? [kg(w.tonnage)] : []), ...(w.minutes ? [`${num(w.minutes)}\u00a0хв`] : [])]
  return (
    <>
      <h2 className="h2 mt-3 break-words">{records.length ? plural(records.length, 'новий рекорд', 'нові рекорди', 'нових рекордів') : w.name}</h2>
      <p className="text-[14px] text-muted">{[...(records.length ? [w.name] : []), ...facts].join(' · ')}</p>
      <ul className="mt-2">{(all ? list : list.slice(0, SHOWN)).map((e, i) => <Exercise key={i} e={e} />)}</ul>
      {list.length > SHOWN && !all && <button type="button" className="min-h-11 text-[14px] text-muted underline underline-offset-4" onClick={() => setAll(true)}>Ще {plural(list.length - SHOWN, 'вправа', 'вправи', 'вправ')}</button>}
    </>
  )
}
const Exercise = ({ e }: { e: FeedExercise }) => (
  <li className="flex min-h-11 items-center gap-3 border-t border-line first:border-0">
    <span className="min-w-0 flex-1 py-1 break-words">{e.name}{e.record && <span className="flex items-center gap-1 text-[14px] text-good"><Icon name="star" size={16} />1ПМ {num(e.record.from, 1)} → {kg(e.record.to)}</span>}</span>
    <span className="flex-none font-bold tabular-nums">{setLabel(e, e.load_type)}</span>
  </li>
)
