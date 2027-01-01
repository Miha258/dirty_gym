import { useState } from 'react'
import { api } from '../../sync/api.ts'
import { Icon, useToast } from '../../ui/kit.tsx'
import { by } from '../../ui/look.ts'
import { ios } from '../../ui/install-state.ts'
import { act, type Place, setPlace, useBros } from './bros.ts'

export const GEO: Record<number, string> = { 1: 'Немає доступу до геолокації. Дозволь її для цього сайту в налаштуваннях телефона.', 2: 'Не вдалося визначити місце. Спробуй ближче до вікна.', 3: 'Не вдалося визначити місце. Спробуй ще раз.' }
// Вихід з акаунта прибирає цей ключ (sync/service.ts): згода належить людині, а не телефону
const KEY = 'show-place'
export const placeWanted = () => localStorage.getItem(KEY) === 'on'

/** Одна точка на початку тренування, без стеження. Повертає текст помилки або null. */
export const sendPlace = () => new Promise<string | null>((done) => {
  if (!navigator.geolocation) return done('Цей браузер не вміє визначати місце')
  navigator.geolocation.getCurrentPosition(
    (p) => done(placeWanted() ? setPlace({ lat: p.coords.latitude, lon: p.coords.longitude }) : null),
    (e) => done(GEO[e.code]), { enableHighAccuracy: true, timeout: 20_000, maximumAge: 60_000 })
})

export function PlaceToggle() {
  const { data } = useBros()
  const toast = useToast()
  const [on, setOn] = useState(placeWanted)
  const [busy, setBusy] = useState(false)
  if (!data?.bros.length) return null
  const set = (x: boolean) => { if (x) localStorage.setItem(KEY, 'on'); else localStorage.removeItem(KEY); setOn(x) }
  const toggle = async () => {
    setBusy(true)
    set(!on)
    // Одразу питаємо дозвіл телефона, щоб він не вискочив посеред тренування. Поза залом сервер точку не зберігає.
    const e = await (on ? act(() => api('DELETE', '/bros/gym/place')) : sendPlace())
    setBusy(false)
    if (!e) return
    if (!on) set(false)
    toast({ text: e, tone: 'bad' })
  }
  return (
    <button type="button" role="switch" aria-checked={on} disabled={busy} onClick={() => void toggle()} className="card flex w-full items-center gap-3 text-left">
      <span className="min-w-0 flex-1"><span className="block font-medium">Показувати моє місце</span><span className="block text-[14px] text-muted">{by('Братва побачить', 'Сестри побачать')} на карті, де ти тренуєшся, поки ти в залі</span></span>
      <span aria-hidden className={`flex h-8 w-13 flex-none items-center rounded-full p-1 transition-colors ${on ? 'bg-accent' : 'bg-raised'}`}><span className={`size-6 rounded-full bg-white transition-transform duration-300 ease-[var(--spring)] ${on ? 'translate-x-5' : ''}`} /></span>
    </button>
  )
}

/** Плитки OpenStreetMap показуємо меншими за їхні 256 px, інакше на телефоні вони розмиті */
const TILE = 160
const spot = ({ lat, lon }: Place, zoom: number) => {
  const n = 2 ** zoom
  const r = (lat * Math.PI) / 180
  return { x: ((lon + 180) / 360) * n, y: ((1 - Math.asinh(Math.tan(r)) / Math.PI) / 2) * n, n }
}
export function PlaceMap({ place, name }: { place: Place; name: string }) {
  const [zoom, setZoom] = useState(17)
  const { x, y, n } = spot(place, zoom)
  const tiles: [number, number][] = []
  for (let ty = Math.floor(y - 0.8); ty <= Math.floor(y + 0.8); ty++) for (let tx = Math.floor(x - 1.6); tx <= Math.floor(x + 1.6); tx++) if (ty >= 0 && ty < n) tiles.push([tx, ty])
  const at = `${place.lat},${place.lon}`
  return (
    <section aria-label="Місце на карті">
      <div className="relative h-56 overflow-hidden rounded-2xl bg-raised">
        <div role="img" aria-label={`Карта: тут тренується ${name}`} className="map-tiles absolute inset-0">
          {tiles.map(([tx, ty]) => <img key={`${zoom}/${tx}/${ty}`} alt="" draggable={false} referrerPolicy="origin" width={TILE} height={TILE} className="absolute max-w-none" style={{ left: `calc(50% + ${Math.round((tx - x) * TILE)}px)`, top: `calc(50% + ${Math.round((ty - y) * TILE)}px)` }}
            src={`https://tile.openstreetmap.org/${zoom}/${((tx % n) + n) % n}/${ty}.png`} />)}
        </div>
        <span aria-hidden className="live-dot !absolute top-1/2 left-1/2 -mt-2.5 -ml-2.5 !size-5 border-3 border-white !bg-accent" />
        <div className="absolute top-2 right-2 flex flex-col gap-2">
          <button type="button" className="grid size-11 place-items-center rounded-xl bg-surface disabled:opacity-40" aria-label="Наблизити" disabled={zoom >= 19} onClick={() => setZoom(zoom + 1)}><Icon name="plus" size={20} /></button>
          <button type="button" className="grid size-11 place-items-center rounded-xl bg-surface disabled:opacity-40" aria-label="Віддалити" disabled={zoom <= 11} onClick={() => setZoom(zoom - 1)}><Icon name="minus" size={20} /></button>
        </div>
        <a className="absolute right-0 bottom-0 rounded-tl-lg bg-surface/85 px-2 py-1 text-[11px] text-muted" href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">© OpenStreetMap</a>
      </div>
      <a className="btn mt-2 w-full" href={ios ? `https://maps.apple.com/?q=${at}` : `https://www.google.com/maps/search/?api=1&query=${at}`} target="_blank" rel="noreferrer">Прокласти маршрут</a>
    </section>
  )
}
