import { useLiveQuery } from 'dexie-react-hooks'
import { useState } from 'react'
import { dumbbells, removeDumbbell } from '../../db/repo.ts'
import { rank } from '../../domain/dumbbells.ts'
import type { DumbbellRow } from '../../domain/types.ts'
import { num } from '../../ui/format.ts'
import { Empty, Page, Sheet, useToast } from '../../ui/kit.tsx'
import { DirtTabs } from '../shared.tsx'
import { addPost, type Post, photoUrl, usePosts } from './dirt.ts'
import { AddPost, NOTE, Photo, PostSheet, votes } from './parts.tsx'

/** Рейтинг грязнульок: твоїх і братви */
export function DirtPage() {
  const { posts, error, reload } = usePosts()
  const [openId, setOpenId] = useState<string | null>(null)
  const list = rank(posts ?? [])
  const open = list.find((p) => p.id === openId)
  return (
    <Page title="Грязь">
      <DirtTabs value="dumbbells" />
      <AddPost onPosted={reload} />
      {error && <p role="status" className="text-warn">{error}</p>}
      {!posts ? !error && <p className="py-6 text-center text-muted">Завантажую…</p>
        : list.length ? <Ranking list={list} onOpen={setOpenId} />
          : <Empty title="Рейтинг порожній">Сфоткай першу грязнульку, а братва її оцінить.</Empty>}
      <Saved onPosted={reload} />
      {open && <PostSheet post={open} onClose={() => setOpenId(null)} onChange={reload} />}
    </Page>
  )
}

const info = (p: Post) => [
  p.mine ? `${p.author} (ти)` : p.author,
  p.votes ? votes(p.votes) + (p.my_score === null ? '' : `, твоя ${p.my_score}`) : 'ще без оцінок',
  ...(!p.mine && p.my_score === null ? ['оціни'] : []),
].join(' · ')

const Ranking = ({ list, onOpen }: { list: (Post & { place: number | null })[]; onOpen: (id: string) => void }) => (
  <ol aria-label="Рейтинг" className="card !py-1">
    {list.map((p) => (
      <li key={p.id} className="border-b border-line last:border-0">
        <button type="button" className="flex w-full items-center gap-3 py-3 text-left" onClick={() => onOpen(p.id)}>
          <span className={`w-7 flex-none text-center text-lg font-bold tabular-nums ${p.place === 1 ? 'text-accent-text' : 'text-muted'}`}>{p.place ?? '–'}</span>
          <img src={photoUrl(p.id)} alt="" loading="lazy" className="size-16 flex-none rounded-xl bg-raised object-cover" />
          <span className="min-w-0 flex-1"><span className="line-clamp-2 font-semibold break-words">{p.name}</span><span className="block text-[14px] break-words text-muted">{info(p)}</span></span>
          <span className="text-2xl font-bold tabular-nums">{p.place === null ? '–' : num(p.average, 1)}</span>
        </button>
      </li>
    ))}
  </ol>
)

/** Фото зі старих версій, де особистий рейтинг лежав лише на телефоні */
function Saved({ onPosted }: { onPosted: () => Promise<void> }) {
  const rows = useLiveQuery(dumbbells)
  const toast = useToast()
  const [openId, setOpenId] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  if (!rows?.length) return null
  const open = rows.find((d) => d.id === openId)
  const score = (d: DumbbellRow) => d.scores.at(-1) ?? null
  const publish = async (d: DumbbellRow) => {
    setBusy(true)
    const e = await addPost({ id: d.id, name: d.name, photo: d.photo, author_score: score(d), author_comment: null })
    if (!e) { await removeDumbbell(d.id); setOpenId(null); await onPosted() }
    setBusy(false)
    toast(e ? { text: e, tone: 'bad' } : { text: 'Братва вже бачить це фото' })
  }
  return (
    <section className="card !pb-1" aria-label="Лише на цьому телефоні">
      <h2 className="h2">Лише на цьому телефоні</h2>
      <p className="text-[14px] text-muted">Ці фото бачиш тільки ти. Торкнись, щоб показати братві або видалити.</p>
      <ul>{rows.map((d) => (
        <li key={d.id} className="border-b border-line last:border-0"><button type="button" className="flex w-full items-center gap-3 py-3 text-left" onClick={() => setOpenId(d.id)}>
          <img src={d.photo} alt="" className="size-16 flex-none rounded-xl bg-raised object-cover" /><span className="line-clamp-2 min-w-0 flex-1 font-semibold break-words">{d.name}</span></button></li>))}</ul>
      {open && (
        <Sheet title={open.name} onClose={() => setOpenId(null)}>
          <div className="space-y-3">
            <Photo src={open.photo} alt={open.name} />
            <p className="text-muted">{NOTE}{score(open) !== null && ` Твоя оцінка ${score(open)} буде видна як оцінка автора.`}</p>
            <button type="button" className="btn btn-main w-full" disabled={busy} onClick={() => void publish(open)}>Показати братві</button>
            <button type="button" className="btn btn-bad w-full" disabled={busy} onClick={async () => { if (confirm(`Видалити «${open.name}»?`)) { await removeDumbbell(open.id); setOpenId(null) } }}>Видалити</button>
          </div>
        </Sheet>
      )}
    </section>
  )
}
