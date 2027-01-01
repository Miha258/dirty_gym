import { type ReactNode, useEffect, useRef, useState } from 'react'
import { confetti } from '../../ui/confetti.ts'
import { num, plural } from '../../ui/format.ts'
import { Icon, Sheet, useToast } from '../../ui/kit.tsx'
import { by } from '../../ui/look.ts'
import { addPost, type Post, photoUrl, ratePost, removePost, videoUrl } from './dirt.ts'
import { shrinkPhoto } from './photo.ts'
import { isVideo, prepareVideo, VideoError } from './video.ts'

export const NOTE = `Це ${by('побачить і оцінить братва', 'побачать і оцінять сестри')}. Лише речі, без людей у кадрі.`
export const votes = (n: number) => plural(n, 'оцінка', 'оцінки', 'оцінок')
/** «8,5 · 2 оцінки · автор: 10» */
export const summary = (p: Pick<Post, 'votes' | 'average' | 'author_score'>) => [
  ...(p.votes ? [num(p.average, 1), votes(p.votes)] : ['Ще без оцінок']), ...(p.author_score === null ? [] : [`автор: ${p.author_score}`]),
].join(' · ')

interface Draft { id: string; photo: string; video?: Blob }

/** Кнопки камери й галереї; після вибору відкривають форму поста */
export function AddPost({ onPosted }: { onPosted: () => Promise<void> }) {
  const toast = useToast()
  const camera = useRef<HTMLInputElement>(null)
  const camcorder = useRef<HTMLInputElement>(null)
  const gallery = useRef<HTMLInputElement>(null)
  const [draft, setDraft] = useState<Draft | null>(null)
  const [preparing, setPreparing] = useState(false)
  const pick = async (input: HTMLInputElement) => {
    const file = input.files?.[0]
    if (!file) return
    const video = isVideo(file)
    setPreparing(true)
    try { setDraft({ ...(video ? await prepareVideo(file) : { photo: await shrinkPhoto(file) }), id: crypto.randomUUID() }) } catch (e) { toast({ text: e instanceof VideoError ? e.message : `Не вдалося відкрити ${video ? 'відео' : 'фото'}. Спробуй інше.`, tone: 'bad' }) }
    setPreparing(false)
    input.value = ''
  }
  return (
    <>
      <div className="flex gap-2">
        <button type="button" className="btn btn-main flex-1 !px-2" disabled={preparing} onClick={() => camera.current!.click()}><Icon name="camera" />Фото</button>
        <button type="button" className="btn btn-main flex-1 !px-2" disabled={preparing} onClick={() => camcorder.current!.click()}><Icon name="video" />Відео</button>
        <button type="button" className="btn flex-1 !px-2" disabled={preparing} onClick={() => gallery.current!.click()}>Галерея</button>
      </div>
      {preparing && <p role="status" className="text-muted">Відкриваю…</p>}
      <input ref={camera} type="file" accept="image/*" capture="environment" hidden aria-label="Фото з камери" onChange={(e) => void pick(e.target)} />
      <input ref={camcorder} type="file" accept="video/*" capture="environment" hidden aria-label="Відео з камери" onChange={(e) => void pick(e.target)} />
      <input ref={gallery} type="file" accept="image/*,video/*" hidden aria-label="Фото або відео з галереї" onChange={(e) => void pick(e.target)} />
      {draft && <NewSheet draft={draft} onClose={() => setDraft(null)} onPosted={onPosted} />}
    </>
  )
}

function NewSheet({ draft: { video, ...draft }, onClose, onPosted }: { draft: Draft; onClose: () => void; onPosted: () => Promise<void> }) {
  const [name, setName] = useState('')
  const [score, setScore] = useState<number | null>(null)
  const [comment, setComment] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [share, setShare] = useState<number | null>(null)
  const [preview, setPreview] = useState<string>()
  const closed = useRef(new AbortController())
  useEffect(() => {
    if (!video) return
    const url = URL.createObjectURL(video)
    setPreview(url)
    return () => URL.revokeObjectURL(url)
  }, [video])
  const close = () => { closed.current.abort(); onClose() }
  return (
    <Sheet title="Нова грязнулька" onClose={close}>
      <form className="space-y-3" onSubmit={async (e) => {
        e.preventDefault()
        setBusy(true)
        setError(null)
        const { signal } = closed.current
        const err = await addPost({ ...draft, name: name.trim() || 'Грязнулька', author_score: score, author_comment: score === null ? null : comment }, video && { video, onProgress: setShare, signal })
        if (signal.aborted) return
        if (!err) await onPosted()
        setBusy(false)
        setShare(null)
        if (err) setError(err)
        else onClose()
      }}>
        {video ? <Video src={preview} poster={draft.photo} name="Нове відео" className="max-h-[24dvh]" /> : <Photo src={draft.photo} alt="Нове фото" small />}
        <p className="text-[14px] text-muted">{NOTE}</p>
        <input className="field" placeholder="Назва" aria-label="Назва грязнульки" maxLength={60} value={name} onChange={(e) => setName(e.target.value)} />
        <p className="text-muted">Твоя оцінка, необов’язково. У середню не входить.</p>
        {/* Повторний дотик знімає оцінку */}
        <Scores value={score} onPick={(n) => setScore(n === score ? null : n)} />
        {score !== null && <CommentField show value={comment} onChange={setComment} />}
        {error && <p role="alert" className="text-bad">{error}</p>}
        <Send disabled={busy}>{!busy ? 'Запостити' : share === null ? 'Надсилаю…' : `Надсилаю відео… ${Math.round(share * 100)}%`}</Send>
      </form>
    </Sheet>
  )
}

const Scores = ({ value, disabled, onPick }: { value: number | null; disabled?: boolean; onPick: (n: number) => void }) => (
  <div role="group" aria-label="Оцінка від 0 до 10" className="grid grid-cols-6 gap-2">
    {Array.from({ length: 11 }, (_, n) => (
      <button key={n} type="button" disabled={disabled} aria-label={`Оцінка ${n}`} aria-pressed={value === n} onClick={() => { if (n === 10 && value !== 10) confetti(); onPick(n) }}
        className="transition-colors aria-pressed:[animation:pop_.35s_ease-out] h-12 rounded-xl bg-raised text-lg font-bold tabular-nums active:brightness-90 disabled:opacity-45 aria-pressed:bg-accent aria-pressed:text-accent-ink">{n}</button>
    ))}
  </div>
)

const reveal = (el: HTMLElement | null) => el?.scrollIntoView({ block: 'nearest' })
/** Поле з'являється після вибору оцінки; show докручує до нього, бо інакше воно лишилося б під кнопкою */
const CommentField = ({ value, show, onChange }: { value: string; show: boolean; onChange: (s: string) => void }) => (
  <textarea ref={show ? reveal : null} className="field scroll-mb-24 resize-none" rows={2} maxLength={200} placeholder="Коментар до оцінки, необов’язково" aria-label="Коментар до оцінки" value={value} onChange={(e) => onChange(e.target.value)} />
)

/** Спершу слово автора, далі братва від нових до старих; max обмежує лише братву */
export function Comments({ post, max }: { post: Pick<Post, 'author' | 'author_score' | 'author_comment' | 'comments'>; max?: number }) {
  const list = post.comments.slice(0, max)
  const rest = post.comments.length - list.length
  if (!post.author_comment && !list.length) return null
  const row = (key: string, name: string, score: number | null, text: string) => (
    <li key={key} className="break-words"><span className="font-semibold">{name}</span> <span className="text-muted tabular-nums">{score}</span> {text}</li>
  )
  return (
    <div className="relative mt-3 text-[15px]">
      <ul aria-label="Коментарі" className="space-y-1.5">
        {post.author_comment && row('author', `${post.author} (автор)`, post.author_score, post.author_comment)}
        {list.map((c, i) => row(String(i), c.me ? `${c.name} (ти)` : c.name, c.score, c.comment))}
      </ul>
      {rest > 0 && <p className="mt-1.5 text-muted">Ще {plural(rest, 'коментар', 'коментарі', 'коментарів')}</p>}
    </div>
  )
}

/** Завжди на екрані: інакше оцінку легко обрати й закрити вікно, не зберігши */
const Send = ({ disabled, children }: { disabled: boolean; children: ReactNode }) => (
  <div className="sticky bottom-[calc(-1*max(20px,var(--safe-bottom)))] mb-[calc(-1*max(20px,var(--safe-bottom)))] bg-surface pt-1 pb-[max(20px,var(--safe-bottom))]"><button className="btn btn-main w-full" disabled={disabled}>{children}</button></div>
)

export const Photo = ({ src, alt, small }: { src: string; alt: string; small?: boolean }) => <img src={src} alt={alt} className={`${small ? 'max-h-[24dvh]' : 'max-h-[38dvh]'} w-full rounded-2xl bg-raised object-contain`} />

/** До натискання вантажиться лише обкладинка. Грає завжди одне відео. */
export const Video = ({ src, poster, name, className }: { src: string | undefined; poster: string; name: string; className: string }) => (
  <video src={src} poster={poster} aria-label={name} controls playsInline preload="none" className={`w-full rounded-2xl bg-raised object-contain ${className}`}
    onPlay={(e) => document.querySelectorAll('video').forEach((v) => v !== e.currentTarget && v.pause())} />
)

/** Кожен оцінює один раз, оцінку можна змінити. Своє фото автор тут не оцінює. */
export function PostSheet({ post, onClose, onChange }: { post: Post; onClose: () => void; onChange: () => Promise<void> }) {
  const toast = useToast()
  const [busy, setBusy] = useState(false)
  const [score, setScore] = useState(post.my_score)
  const [comment, setComment] = useState(post.comments.find((c) => c.me)?.comment ?? '')
  const run = async (action: Promise<string | null>, done: string) => {
    setBusy(true)
    const e = await action
    if (!e) onClose()
    toast(e ? { text: e, tone: 'bad' } : { text: done })
    await onChange()
    setBusy(false)
  }
  return (
    <Sheet title={post.name} onClose={onClose}>
      <div className="space-y-3">
        {post.video ? <Video src={videoUrl(post.id)} poster={photoUrl(post.id)} name={post.name} className={post.mine ? 'max-h-[38dvh]' : 'max-h-[24dvh]'} /> : <Photo src={photoUrl(post.id)} alt={post.name} small={!post.mine} />}
        <p>{summary(post)}</p>
        <p className="text-muted">{post.mine ? `Це твоє ${post.video ? 'відео' : 'фото'}, ${by('його оцінює братва', 'його оцінюють сестри')}.` : `Автор: ${post.author}. ${post.my_score === null ? 'Постав свою оцінку:' : 'Твою оцінку можна змінити:'}`}</p>
        {post.mine
          ? <button type="button" className="btn btn-bad w-full" disabled={busy} onClick={() => confirm(`Видалити «${post.name}»?`) && void run(removePost(post.id), 'Видалено')}>Видалити</button>
          : (
            <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); if (score !== null) void run(ratePost(post.id, score, comment), `${post.name}: твоя оцінка ${score}`) }}>
              <Scores value={score} disabled={busy} onPick={setScore} />
              {score !== null && <CommentField show={post.my_score === null} value={comment} onChange={setComment} />}
              <Send disabled={busy || score === null}>{busy ? 'Надсилаю…' : 'Зберегти оцінку'}</Send>
            </form>
          )}
        <Comments post={post} />
      </div>
    </Sheet>
  )
}
