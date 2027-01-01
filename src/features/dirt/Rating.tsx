import { useLiveQuery } from 'dexie-react-hooks'
import { useState } from 'react'
import { dumbbells, removeDumbbell } from '../../db/repo.ts'
import { rank } from '../../domain/dumbbells.ts'
import type { DumbbellRow } from '../../domain/types.ts'
import { num } from '../../ui/format.ts'
import { Icon, Sheet, useToast } from '../../ui/kit.tsx'
import { by } from '../../ui/look.ts'
import { addPost, type DatedPost, type Post, photoUrl } from './dirt.ts'
import { NOTE, Photo, votes } from './parts.tsx'

type Ranked = Post & { place: number | null }

/** Три найкращі над постами; увесь рейтинг відкривається окремо. Поки оцінок немає, показувати нічого. */
export function Top({ posts, onOpen }: { posts: DatedPost[]; onOpen: (id: string) => void }) {
  const [all, setAll] = useState(false)
  const list = rank(posts)
  const best = list.filter((p) => p.place !== null).slice(0, 3)
  if (!best.length) return null
  return (
    <section className="card !pb-1" aria-label="Топ грязнульок">
      <div className="flex items-center justify-between gap-3"><h2 className="h2">Топ грязнульок</h2>
        {list.length > best.length && <button type="button" className="-my-2 min-h-11 text-accent-text" onClick={() => setAll(true)}>Весь рейтинг</button>}</div>
      <Ranking list={best} onOpen={onOpen} />
      {all && <Sheet title="Рейтинг грязнульок" onClose={() => setAll(false)}><Ranking list={list} onOpen={(id) => { setAll(false); onOpen(id) }} /></Sheet>}
    </section>
  )
}

const info = (p: Post) => [
  p.mine ? `${p.author} (ти)` : p.author,
  p.votes ? votes(p.votes) + (p.my_score === null ? '' : `, твоя ${p.my_score}`) : 'ще без оцінок',
  ...(!p.mine && p.my_score === null ? ['оціни'] : []),
].join(' · ')

const Ranking = ({ list, onOpen }: { list: Ranked[]; onOpen: (id: string) => void }) => (
  <ol aria-label="Рейтинг">
    {list.map((p) => (
      <li key={p.id} className="border-b border-line last:border-0">
        <button type="button" className="flex w-full items-center gap-3 py-3 text-left" onClick={() => onOpen(p.id)}>
          <span className={`w-7 flex-none text-center text-lg font-bold tabular-nums ${p.place === 1 ? 'text-accent-text' : 'text-muted'}`}>{p.place ?? '–'}</span>
          <span className="relative flex-none"><img src={photoUrl(p.id)} alt="" loading="lazy" className="size-16 rounded-xl bg-raised object-cover" />{p.video && <span className="absolute right-1 bottom-1 grid size-6 place-items-center rounded-full bg-black/60 text-white"><Icon name="play" size={14} /></span>}</span>
          <span className="min-w-0 flex-1"><span className="line-clamp-2 font-semibold break-words">{p.name}</span><span className="block text-[14px] break-words text-muted">{info(p)}</span></span>
          <span className="text-2xl font-bold tabular-nums">{p.place === null ? '–' : num(p.average, 1)}</span>
        </button>
      </li>
    ))}
  </ol>
)

/** Фото зі старих версій, де особистий рейтинг лежав лише на телефоні */
export function Saved({ onPosted }: { onPosted: () => Promise<void> }) {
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
    toast(e ? { text: e, tone: 'bad' } : { text: by('Братва вже бачить це фото', 'Сестри вже бачать це фото') })
  }
  return (
    <section className="card !pb-1" aria-label="Лише на цьому телефоні">
      <h2 className="h2">Лише на цьому телефоні</h2>
      <p className="text-[14px] text-muted">Ці фото бачиш тільки ти. Торкнись, щоб {by('показати братві', 'показати сестрам')} або видалити.</p>
      <ul>{rows.map((d) => (
        <li key={d.id} className="border-b border-line last:border-0"><button type="button" className="flex w-full items-center gap-3 py-3 text-left" onClick={() => setOpenId(d.id)}>
          <img src={d.photo} alt="" className="size-16 flex-none rounded-xl bg-raised object-cover" /><span className="line-clamp-2 min-w-0 flex-1 font-semibold break-words">{d.name}</span></button></li>))}</ul>
      {open && (
        <Sheet title={open.name} onClose={() => setOpenId(null)}>
          <div className="space-y-3">
            <Photo src={open.photo} alt={open.name} />
            <p className="text-muted">{NOTE}{score(open) !== null && ` Твоя оцінка ${score(open)} буде видна як оцінка автора.`}</p>
            <button type="button" className="btn btn-main w-full" disabled={busy} onClick={() => void publish(open)}>{by('Показати братві', 'Показати сестрам')}</button>
            <button type="button" className="btn btn-bad w-full" disabled={busy} onClick={async () => { if (confirm(`Видалити «${open.name}»?`)) { await removeDumbbell(open.id); setOpenId(null) } }}>Видалити</button>
          </div>
        </Sheet>
      )}
    </section>
  )
}
