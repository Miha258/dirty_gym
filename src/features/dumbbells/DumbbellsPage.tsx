import { useLiveQuery } from 'dexie-react-hooks'
import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router'
import { addDumbbell, dumbbells, rateDumbbell, removeDumbbell, undoDumbbellScore } from '../../db/repo.ts'
import { rankDumbbells } from '../../domain/dumbbells.ts'
import { attempt, useSync } from '../../sync/service.ts'
import { num } from '../../ui/format.ts'
import { Empty, Icon, Page, Segmented, Sheet, useToast } from '../../ui/kit.tsx'
import { GroupView } from './GroupView.tsx'
import { clearPending, createGroup, type GroupRef, joinGroup, myGroups, pendingCode, takeCodeFromLink } from './groups.ts'
import { AddDumbbell, Photo, RankList, Scores, votes } from './parts.tsx'

const back = <Link to="/more" className="grid size-12 place-items-center text-muted" aria-label="Назад"><Icon name="close" /></Link>
const SELECTED = 'dumbbellGroup'

export function DumbbellsPage() {
  const { email, server } = useSync()
  const [groups, setGroups] = useState<GroupRef[]>([])
  const [offline, setOffline] = useState(false)
  const [selected, setSelected] = useState(() => localStorage.getItem(SELECTED) ?? '')
  const [adding, setAdding] = useState(() => { takeCodeFromLink(); return pendingCode() !== null })
  const select = (id: string) => { setSelected(id); if (id) localStorage.setItem(SELECTED, id); else localStorage.removeItem(SELECTED) }
  const load = useCallback(async () => {
    if (!email) return setGroups([])
    setOffline((await attempt(async () => setGroups(await myGroups()))) !== null)
  }, [email])
  useEffect(() => {
    void load()
    // Посилання, відкрите у вже запущеному додатку, міняє лише частину після #
    const onHash = () => { takeCodeFromLink(); if (pendingCode()) setAdding(true) }
    addEventListener('hashchange', onHash)
    addEventListener('online', load)
    return () => { removeEventListener('hashchange', onHash); removeEventListener('online', load) }
  }, [load])
  const current = groups.find((g) => g.id === selected)
  const closeAdd = () => { clearPending(); setAdding(false) }
  return (
    <Page title="Грязь" action={back}>
      {server !== 'none' && (
        <div role="group" aria-label="Чий рейтинг" className="no-scrollbar -mx-4 flex gap-2 overflow-x-auto px-4">
          <button type="button" className="chip" aria-pressed={!current} onClick={() => select('')}>Мій</button>
          {groups.map((g) => <button key={g.id} type="button" className="chip max-w-56 truncate" aria-pressed={g.id === selected} onClick={() => select(g.id)}>{g.name}</button>)}
          <button type="button" className="chip inline-flex items-center gap-1" onClick={() => setAdding(true)}><Icon name="plus" size={18} />Група</button>
        </div>
      )}
      {offline && <p role="status" className="text-warn">Групи недоступні: немає зв’язку із сервером.</p>}
      {current ? <GroupView key={current.id} id={current.id} onLeft={() => { select(''); void load() }} /> : <Local />}
      {adding && (email
        ? <GroupSheet onClose={closeAdd} onDone={async (id) => { closeAdd(); select(id); await load() }} />
        : <Sheet title="Спільний рейтинг" onClose={closeAdd}><p className="text-muted">Щоб оцінювати разом, увійди або створи акаунт, а потім повернись сюди.{pendingCode() && ' Запрошення збережено.'}</p><Link to="/more" className="btn btn-main mt-4 w-full">До входу</Link></Sheet>)}
    </Page>
  )
}

function GroupSheet({ onClose, onDone }: { onClose: () => void; onDone: (id: string) => Promise<void> }) {
  const [mode, setMode] = useState<'join' | 'create'>(pendingCode() ? 'join' : 'create')
  const [name, setName] = useState('')
  const [code, setCode] = useState(pendingCode() ?? '')
  const [nickname, setNickname] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const joining = mode === 'join'
  return (
    <Sheet title="Спільний рейтинг" onClose={onClose}>
      <form className="space-y-3" onSubmit={async (e) => {
        e.preventDefault()
        setBusy(true)
        const err = await attempt(async () => { const { id } = joining ? await joinGroup(code, nickname) : await createGroup(name, nickname); await onDone(id) })
        if (err) { setError(err); setBusy(false) }
      }}>
        <Segmented label="Дія" value={mode} options={[['create', 'Створити групу'], ['join', 'Вступити']]} onChange={(m) => { setMode(m); setError(null) }} />
        {joining
          ? <input className="field uppercase placeholder:normal-case" placeholder="Код групи" aria-label="Код групи" autoCapitalize="characters" autoComplete="off" spellCheck={false} maxLength={40} value={code} onChange={(e) => setCode(e.target.value)} />
          : <input className="field" placeholder="Назва групи" aria-label="Назва групи" maxLength={60} value={name} onChange={(e) => setName(e.target.value)} />}
        <input className="field" placeholder="Твій псевдонім у групі" aria-label="Псевдонім" autoComplete="nickname" maxLength={20} value={nickname} onChange={(e) => setNickname(e.target.value)} />
        <p className="text-[14px] text-muted">Учасники бачать псевдонім і твої фото. Тренування покажемо, лише якщо увімкнути це в дашборді. Email не бачить ніхто.</p>
        {error && <p role="alert" className="text-bad">{error}</p>}
        <button className="btn btn-main w-full" disabled={busy || nickname.trim().length < 3 || !(joining ? code : name).trim()}>{joining ? 'Вступити в групу' : 'Створити'}</button>
      </form>
    </Sheet>
  )
}

function Local() {
  const rows = useLiveQuery(dumbbells)
  const [openId, setOpenId] = useState<string | null>(null)
  if (!rows) return null
  const list = rankDumbbells(rows)
  const open = list.find((d) => d.id === openId)
  return (
    <>
      <AddDumbbell onSave={async (d) => { try { await addDumbbell(d); return null } catch { return 'Не вдалося зберегти. Можливо, на пристрої бракує місця.' } }} />
      {list.length ? <RankList items={list.map((d) => ({ ...d, info: votes(d.votes) }))} onOpen={setOpenId} /> : <Empty title="Рейтинг порожній">Сфоткай гантелю й постав їй оцінку від 0 до 10.</Empty>}
      <p className="text-[14px] text-muted">Цей рейтинг зберігається лише на пристрої та входить у резервну копію. Щоб оцінювати з друзями, додай групу.</p>
      {open && <LocalRateSheet item={open} onClose={() => setOpenId(null)} />}
    </>
  )
}

function LocalRateSheet({ item, onClose }: { item: ReturnType<typeof rankDumbbells>[number]; onClose: () => void }) {
  const toast = useToast()
  const rate = async (n: number) => {
    await rateDumbbell(item.id, n)
    onClose()
    toast({ text: `${item.name}: оцінка ${n}`, action: { label: 'Скасувати', run: () => void undoDumbbellScore(item.id) } })
  }
  return (
    <Sheet title={item.name} onClose={onClose}>
      <div className="space-y-3">
        <Photo src={item.photo} alt={item.name} />
        <p className="text-muted">{item.place} місце · середня {num(item.average, 1)} · {votes(item.votes)}. Торкнись числа, щоб додати ще одну оцінку.</p>
        <Scores onPick={(n) => void rate(n)} />
        <button type="button" className="btn btn-bad w-full" onClick={async () => { if (confirm(`Видалити «${item.name}» з рейтингу?`)) { await removeDumbbell(item.id); onClose() } }}>Видалити</button>
      </div>
    </Sheet>
  )
}
