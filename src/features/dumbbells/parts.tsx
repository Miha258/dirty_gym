import { useRef, useState } from 'react'
import { num, plural } from '../../ui/format.ts'
import { Icon, Sheet, useToast } from '../../ui/kit.tsx'
import { shrinkPhoto } from './photo.ts'

export const votes = (n: number) => plural(n, 'оцінка', 'оцінки', 'оцінок')

/** Кнопки камери й галереї; після вибору відкривають форму нової гантелі */
export function AddDumbbell({ note, onSave }: { note?: string; onSave: (d: { id: string; name: string; photo: string; score: number }) => Promise<string | null> }) {
  const toast = useToast()
  const camera = useRef<HTMLInputElement>(null)
  const gallery = useRef<HTMLInputElement>(null)
  const [draft, setDraft] = useState<{ id: string; photo: string } | null>(null)
  const pick = async (input: HTMLInputElement) => {
    const file = input.files?.[0]
    if (file) try { setDraft({ photo: await shrinkPhoto(file), id: crypto.randomUUID() }) } catch { toast({ text: 'Не вдалося відкрити фото. Спробуй інше.', tone: 'bad' }) }
    input.value = ''
  }
  return (
    <>
      <div className="flex gap-2">
        <button type="button" className="btn btn-main flex-1" onClick={() => camera.current!.click()}><Icon name="camera" />Сфоткати</button>
        <button type="button" className="btn flex-1" onClick={() => gallery.current!.click()}>З галереї</button>
      </div>
      <input ref={camera} type="file" accept="image/*" capture="environment" hidden aria-label="Фото з камери" onChange={(e) => void pick(e.target)} />
      <input ref={gallery} type="file" accept="image/*" hidden aria-label="Фото з галереї" onChange={(e) => void pick(e.target)} />
      {draft && <AddSheet photo={draft.photo} note={note} onClose={() => setDraft(null)} onSave={(f) => onSave({ ...draft, ...f })} />}
    </>
  )
}

function AddSheet({ photo, note, onClose, onSave }: { photo: string; note?: string; onClose: () => void; onSave: (f: { name: string; score: number }) => Promise<string | null> }) {
  const [name, setName] = useState('')
  const [score, setScore] = useState<number | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  return (
    <Sheet title="Нова гантеля" onClose={onClose}>
      <form className="space-y-3" onSubmit={async (e) => {
        e.preventDefault()
        setBusy(true)
        const err = await onSave({ name: name.trim() || 'Гантеля', score: score! })
        setBusy(false)
        if (err) setError(err)
        else onClose()
      }}>
        <Photo src={photo} alt="Нове фото" />
        {note && <p className="text-[14px] text-muted">{note}</p>}
        <input className="field" placeholder="Назва, наприклад «Гумова 20 кг»" aria-label="Назва гантелі" maxLength={60} value={name} onChange={(e) => setName(e.target.value)} />
        <Scores value={score} onPick={setScore} />
        {error && <p role="alert" className="text-bad">{error}</p>}
        <button className="btn btn-main w-full" disabled={score === null || busy}>{busy ? 'Зберігаю…' : 'Додати в рейтинг'}</button>
      </form>
    </Sheet>
  )
}

export function Scores({ value, disabled, onPick }: { value?: number | null; disabled?: boolean; onPick: (n: number) => void }) {
  return (
    <div role="group" aria-label="Оцінка від 0 до 10" className="grid grid-cols-6 gap-2">
      {Array.from({ length: 11 }, (_, n) => (
        <button key={n} type="button" disabled={disabled} aria-label={`Оцінка ${n}`} aria-pressed={value === undefined ? undefined : value === n} onClick={() => onPick(n)}
          className="h-12 rounded-xl bg-raised text-lg font-bold tabular-nums active:brightness-90 disabled:opacity-45 aria-pressed:bg-accent aria-pressed:text-accent-ink">{n}</button>
      ))}
    </div>
  )
}

export const Photo = ({ src, alt }: { src: string; alt: string }) => <img src={src} alt={alt} className="max-h-[38dvh] w-full rounded-2xl bg-raised object-contain" />

export interface RankItem { id: string; place: number; name: string; photo: string; average: number; info: string }
export const RankList = ({ items, onOpen }: { items: RankItem[]; onOpen: (id: string) => void }) => (
  <ol aria-label="Рейтинг" className="card !py-1">
    {items.map((d) => (
      <li key={d.id} className="border-b border-line last:border-0">
        <button type="button" className="flex w-full items-center gap-3 py-3 text-left" onClick={() => onOpen(d.id)}>
          <span className={`w-7 flex-none text-center text-lg font-bold tabular-nums ${d.place === 1 ? 'text-accent-text' : 'text-muted'}`}>{d.place}</span>
          <img src={d.photo} alt="" loading="lazy" className="size-16 flex-none rounded-xl bg-raised object-cover" />
          <span className="min-w-0 flex-1"><span className="line-clamp-2 font-semibold break-words">{d.name}</span><span className="block text-[14px] break-words text-muted">{d.info}</span></span>
          <span className="text-2xl font-bold tabular-nums">{num(d.average, 1)}</span>
        </button>
      </li>
    ))}
  </ol>
)
