import { useCallback, useEffect, useRef, useState } from 'react'
import { Link } from 'react-router'
import { api } from '../../sync/api.ts'
import { attempt } from '../../sync/service.ts'
import { ago } from '../../ui/format.ts'
import { Empty, Icon, Page } from '../../ui/kit.tsx'
import { photoUrl } from '../dirt/dirt.ts'
import { AddPost, Comments, PostSheet, summary } from '../dirt/parts.tsx'
import { DirtTabs } from '../shared.tsx'
import { type FeedItem, useBros } from './bros.ts'
import { MonthSheet } from './MonthSheet.tsx'
import { Avatar, monthName, PersonSheet, PostView } from './PersonSheet.tsx'

const load = (before?: string) => api<{ items: FeedItem[]; next: string | null }>('GET', `/bros/feed?${new URLSearchParams({ photos: '1', ...(before && { before }) })}`)

/** Грязнульки братви та підсумки місяців, від нових до старих. Тренування лишаються в «Історії». */
export function FeedPage() {
  const { data } = useBros()
  const [feed, setFeed] = useState<{ items: FeedItem[]; next: string | null } | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [person, setPerson] = useState<string | null>(null)
  const [posting, setPosting] = useState(false)
  const [openKey, setOpenKey] = useState<string | null>(null)
  const open = feed?.items.find((i) => i.key === openKey)
  const turn = useRef(0)
  const shown = useRef(0)
  shown.current = feed?.items.length ?? 0
  const posted = data?.me.posted_at
  const bros = data?.bros.length
  const refresh = useCallback(async () => {
    const mine = ++turn.current
    setError(await attempt(async () => {
      let f = await load()
      // Оновлюємо все, що вже догортали, щоб список не стрибнув угору
      while (f.next && f.items.length < shown.current) { const p = await load(f.next); f = { items: [...f.items, ...p.items], next: p.next } }
      if (mine === turn.current) setFeed(f)
    }))
  }, [])
  useEffect(() => { void refresh() }, [refresh, posted, bros])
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
      <AddPost onPosted={refresh} />
      <button type="button" className="btn w-full" disabled={!data} onClick={() => setPosting(true)}><Icon name="share" size={20} />Поділитися місяцем</button>
      {error && <p role="status" className="text-warn">{feed ? error : 'Стрічка недоступна: немає зв’язку із сервером.'}</p>}
      {!feed ? !error && <p className="py-6 text-center text-muted">Завантажую…</p> : !feed.items.length ? <Empty title="Стрічка порожня">Сфоткай першу грязнульку: братва побачить її тут і оцінить.</Empty> : (
        <ul aria-label="Стрічка" className="space-y-3">{feed.items.map((i) => <li key={i.key}><Card item={i} onPerson={() => setPerson(i.user_id)} onOpen={() => setOpenKey(i.key)} /></li>)}</ul>
      )}
      {feed?.next && <button type="button" className="btn w-full" disabled={busy} onClick={() => void more()}>Показати ще</button>}
      {bros === 0 && <p className="text-[14px] text-muted">Поки твої пости бачиш лише ти. <Link to="/bros" className="text-ink underline underline-offset-4">Додай братву</Link></p>}
      {posting && <MonthSheet onClose={() => setPosting(false)} />}
      {open?.kind === 'photo' && <PostSheet post={{ ...open.data, author: open.name, mine: open.me }} onClose={() => setOpenKey(null)} onChange={refresh} />}
      {person && <PersonSheet id={person} onClose={() => setPerson(null)} />}
    </Page>
  )
}

function Card({ item, onPerson, onOpen }: { item: FeedItem; onPerson: () => void; onOpen: () => void }) {
  return (
    <article className="card" aria-label={`${item.name}: ${item.kind === 'month' ? 'підсумок місяця' : item.data.name}`}>
      <button type="button" className="flex min-h-11 w-full items-center gap-3 text-left" onClick={onPerson}>
        <Avatar name={item.name} />
        <span className="min-w-0 flex-1"><span className="block truncate font-semibold">{item.name}{item.me && ' (ти)'}</span><span className="block text-[14px] text-muted">{ago(item.at)}</span></span>
      </button>
      {item.kind === 'month' ? <><h2 className="h2 mt-3">Підсумок: {monthName(item.data.month)}</h2><div className="mt-1"><PostView post={item.data} /></div></> : <PhotoPost p={item.data} author={item.name} me={item.me} onOpen={onOpen} />}
    </article>
  )
}

function PhotoPost({ p, author, me, onOpen }: { p: Extract<FeedItem, { kind: 'photo' }>['data']; author: string; me: boolean; onOpen: () => void }) {
  return (
    <>
      <button type="button" className="mt-3 block w-full" aria-label={`Відкрити фото: ${p.name}`} onClick={onOpen}><img src={photoUrl(p.id)} alt={p.name} loading="lazy" className="aspect-square w-full rounded-xl bg-raised object-cover" /></button>
      <div className="mt-3 flex items-center gap-3">
        <div className="min-w-0 flex-1"><h2 className="h2 break-words">{p.name}</h2><p className="text-[14px] text-muted">{summary(p)}</p></div>
        {!me && <button type="button" className={`btn flex-none ${p.my_score === null ? 'btn-main' : ''}`} onClick={onOpen}>{p.my_score === null ? 'Оцінити' : `Твоя: ${p.my_score}`}</button>}
      </div>
      <Comments post={{ ...p, author }} max={2} />
    </>
  )
}
