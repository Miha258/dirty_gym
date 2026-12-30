import { useState } from 'react'
import { rank } from '../../domain/dumbbells.ts'
import { num, plural } from '../../ui/format.ts'
import { Empty, Icon, Segmented, Sheet, useToast } from '../../ui/kit.tsx'
import { Dashboard } from './Dashboard.tsx'
import { addToGroup, type Group, type GroupDumbbell, inviteLink, photoUrl, rateInGroup, removeFromGroup, removeMember, rotateCode, useGroup } from './groups.ts'
import { AddDumbbell, Photo, RankList, Scores, votes } from './parts.tsx'

export function GroupView({ id, onLeft }: { id: string; onLeft: () => void }) {
  const { data: group, error, reload } = useGroup(id)
  const [tab, setTab] = useState<'dirt' | 'dashboard'>('dirt')
  const [openId, setOpenId] = useState<string | null>(null)
  const [people, setPeople] = useState(false)
  if (error === 'gone') return <Empty title="Групи більше немає"><p>Її видалено, або тебе з неї вилучили.</p><button type="button" className="btn mt-4" onClick={onLeft}>Зрозуміло</button></Empty>
  const problem = error && <p role="status" className="text-warn">{error === 'offline' ? 'Немає зв’язку. Рейтинг групи працює лише з інтернетом.' : error}</p>
  if (!group) return problem || <p className="py-6 text-center text-muted">Завантажую…</p>
  const list = rank(group.dumbbells)
  const open = list.find((d) => d.id === openId)
  return (
    <>
      <Segmented label="Розділ групи" value={tab} options={[['dirt', 'Грязь'], ['dashboard', 'Дашборд']]} onChange={setTab} />
      {tab === 'dirt' && <AddDumbbell note="Фото побачать усі учасники групи. Лише інвентар, без людей у кадрі." onSave={async (d) => { const e = await addToGroup(id, d); if (!e) await reload(); return e }} />}
      <button type="button" className="btn w-full" onClick={() => setPeople(true)}><Icon name="people" />Запросити · {plural(group.members.length, 'учасник', 'учасники', 'учасників')}</button>
      {problem}
      {tab === 'dashboard' ? <Dashboard id={id} /> : list.length
        ? <RankList items={list.map((d) => ({ ...d, photo: photoUrl(id, d.id), info: `${d.author} · ${votes(d.votes)}${d.my_score === null ? ' · оціни' : `, твоя ${d.my_score}`}` }))} onOpen={setOpenId} />
        : <Empty title="Рейтинг порожній">Сфоткай першу гантелю й запроси друзів її оцінити.</Empty>}
      {open && <RateSheet group={group} item={open} onClose={() => setOpenId(null)} reload={reload} />}
      {people && <PeopleSheet group={group} onClose={() => setPeople(false)} reload={reload} onLeft={onLeft} />}
    </>
  )
}

function RateSheet({ group, item, onClose, reload }: { group: Group; item: GroupDumbbell & { place: number }; onClose: () => void; reload: () => Promise<void> }) {
  const toast = useToast()
  const [busy, setBusy] = useState(false)
  const run = async (fn: () => Promise<string | null>, done: string) => {
    setBusy(true)
    const e = await fn()
    if (!e) onClose()
    toast(e ? { text: e, tone: 'bad' } : { text: done })
    await reload()
    setBusy(false)
  }
  return (
    <Sheet title={item.name} onClose={onClose}>
      <div className="space-y-3">
        <Photo src={photoUrl(group.id, item.id)} alt={item.name} />
        <p className="text-muted">{item.place} місце · середня {num(item.average, 1)} · {votes(item.votes)}. Автор: {item.author}. {item.my_score === null ? 'Постав свою оцінку:' : 'Твою оцінку можна змінити:'}</p>
        <Scores value={item.my_score} disabled={busy} onPick={(n) => void run(() => rateInGroup(group.id, item.id, n), `${item.name}: твоя оцінка ${n}`)} />
        {(item.mine || group.admin) && <button type="button" className="btn btn-bad w-full" disabled={busy} onClick={() => confirm(`Видалити «${item.name}» з рейтингу групи?`) && void run(() => removeFromGroup(group.id, item.id), 'Видалено')}>Видалити</button>}
      </div>
    </Sheet>
  )
}

function PeopleSheet({ group, onClose, reload, onLeft }: { group: Group; onClose: () => void; reload: () => Promise<void>; onLeft: () => void }) {
  const toast = useToast()
  const invite = async () => {
    const url = inviteLink(group.code)
    if (matchMedia('(pointer: coarse)').matches && navigator.share) return void (await navigator.share({ title: group.name, text: `Оцінюймо гантелі разом. Код групи: ${group.code}`, url }).catch(() => {}))
    try { await navigator.clipboard.writeText(url); toast({ text: 'Посилання скопійовано' }) } catch { toast({ text: 'Не вдалося скопіювати. Передай код групи.', tone: 'bad' }) }
  }
  const run = async (action: Promise<string | null>) => { const e = await action; if (e) toast({ text: e, tone: 'bad' }); await reload() }
  return (
    <Sheet title={group.name} onClose={onClose}>
      <div className="space-y-3">
        <div className="text-center"><p className="text-muted">Код групи</p><p className="text-2xl font-bold tracking-wider select-all" data-testid="code">{group.code}</p></div>
        <button type="button" className="btn btn-main w-full" onClick={() => void invite()}>Надіслати запрошення</button>
        <p className="text-[14px] text-muted">Кожен, хто має код, може вступити й бачити всі фото.</p>
        <ul aria-label="Учасники">
          {group.members.map((m) => (
            <li key={m.id} className="flex min-h-12 items-center gap-2 border-t border-line">
              <span className="min-w-0 flex-1 break-words">{m.nickname}{m.me && ' (ти)'}</span>
              {m.admin && <span className="text-[14px] text-muted">адмін</span>}
              {group.admin && !m.me && <button type="button" className="grid size-11 place-items-center text-muted" aria-label={`Вилучити ${m.nickname}`} onClick={() => confirm(`Вилучити ${m.nickname}? Усі фото й оцінки цієї людини зникнуть, а код групи зміниться.`) && void run(removeMember(group.id, m.id))}><Icon name="close" size={20} /></button>}
            </li>
          ))}
        </ul>
        {group.admin && <button type="button" className="btn w-full" onClick={() => confirm('Змінити код? Старі запрошення перестануть діяти.') && void run(rotateCode(group.id))}>Змінити код</button>}
        <button type="button" className="btn btn-bad w-full" onClick={async () => {
          if (!confirm(group.members.length === 1 ? `Вийти й видалити групу «${group.name}» разом з усіма фото?` : `Вийти з групи «${group.name}»? Твої фото й оцінки в ній зникнуть.`)) return
          const e = await removeMember(group.id, 'me')
          if (e) toast({ text: e, tone: 'bad' })
          else onLeft()
        }}>Вийти з групи</button>
      </div>
    </Sheet>
  )
}
