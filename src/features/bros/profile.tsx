import { useEffect, useRef, useState } from 'react'
import { seen } from '../../ui/format.ts'
import { Sheet, useToast } from '../../ui/kit.tsx'
import { by } from '../../ui/look.ts'
import { shrinkAvatar } from '../dirt/photo.ts'
import { avatarUrl, type Bro, saveProfile, useBros } from './bros.ts'

const BIO = 160

/** «онлайн» або «офлайн · 5 хв тому», без роду: статі друга додаток не знає */
export const Seen = ({ bro }: { bro: Pick<Bro, 'online' | 'seen_at'> }) => bro.online ? <span className="text-online">онлайн</span> : bro.seen_at ? <span className="text-muted">офлайн · {seen(bro.seen_at)}</span> : null

/** src — ще не збережене фото. Без фото або без зв'язку видно першу літеру імені. */
export function Avatar({ name, id, avatar, src, on, online, className = 'size-10' }: { name: string; id?: string; avatar?: string | null; src?: string | null; on?: boolean; online?: boolean; className?: string }) {
  const url = src ?? (id && avatar ? avatarUrl(id, avatar) : null)
  const [broken, setBroken] = useState<string | null>(null)
  return (
    <span className={`relative grid flex-none place-items-center rounded-full bg-raised font-bold ${className}`} aria-hidden="true">
      {url && url !== broken ? <img src={url} alt="" className="size-full rounded-full object-cover" onError={() => setBroken(url)} /> : [...name][0]?.toUpperCase()}
      {on ? <span className="live-dot !absolute right-0 bottom-0" /> : online && <span className="absolute right-0 bottom-0 size-3 rounded-full border-2 border-surface bg-online" />}
    </span>
  )
}

/** Фото, ім'я й кілька слів про себе */
export function ProfileSheet({ onClose }: { onClose: () => void }) {
  const me = useBros().data?.me
  const toast = useToast()
  const file = useRef<HTMLInputElement>(null)
  const [name, setName] = useState(me?.name ?? '')
  const [bio, setBio] = useState(me?.bio ?? '')
  /** undefined — фото не чіпали, null — прибрали */
  const [photo, setPhoto] = useState<string | null>()
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  useEffect(() => { if (!me) onClose() }, [me])
  if (!me) return null
  const has = photo === undefined ? !!me.avatar : photo !== null
  return (
    <Sheet title="Мій профіль" onClose={onClose}>
      <form className="space-y-3" onSubmit={async (e) => {
        e.preventDefault()
        setBusy(true)
        const err = await saveProfile({ name, bio, avatar: photo })
        setBusy(false)
        if (err) return setError(err)
        toast({ text: 'Профіль збережено' })
        onClose()
      }}>
        <div className="flex items-center gap-4">
          <Avatar name={name || '?'} id={me.id} avatar={photo === null ? null : me.avatar} src={photo} className="size-24 text-[34px]" />
          <div className="min-w-0 flex-1 space-y-1">
            <button type="button" className="btn w-full" onClick={() => file.current!.click()}>{has ? 'Змінити фото' : 'Додати фото'}</button>
            {has && <button type="button" className="min-h-11 w-full text-muted" onClick={() => setPhoto(null)}>Прибрати фото</button>}
          </div>
        </div>
        <input ref={file} type="file" accept="image/*" hidden aria-label="Фото профілю" onChange={async (e) => {
          const f = e.target.files?.[0]
          e.target.value = ''
          if (!f) return
          try { setPhoto(await shrinkAvatar(f)); setError(null) } catch { setError('Не вдалося відкрити фото. Спробуй інше.') }
        }} />
        <label className="block"><span className="mb-1 block text-[14px] text-muted">Ім’я</span>
          <input className="field" placeholder="Ім’я або кличка" autoComplete="nickname" maxLength={30} value={name} onChange={(e) => setName(e.target.value)} /></label>
        <label className="block"><span className="mb-1 flex justify-between text-[14px] text-muted"><span>Про себе</span><span aria-hidden="true">{bio.length}/{BIO}</span></span>
          <textarea className="field" rows={3} placeholder={by('Наприклад: 2 роки в залі, ціль — жим 100 кг', 'Наприклад: 2 роки в залі, ціль — присід 80 кг')} maxLength={BIO} value={bio} onChange={(e) => setBio(e.target.value)} /></label>
        <p className="text-[14px] text-muted">{by('Профіль бачить братва й ті, кому ти надіслав', 'Профіль бачать сестри й ті, кому ти надіслала')} заявку. Email не бачить ніхто.</p>
        {error && <p role="alert" className="text-bad">{error}</p>}
        <button className="btn btn-main w-full" disabled={busy || name.trim().length < 2}>Зберегти</button>
      </form>
    </Sheet>
  )
}
