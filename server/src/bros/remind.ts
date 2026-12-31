import { config } from '../common/config.js'
import type { Db } from '../common/db.js'
import { notify } from '../push/send.js'

/** Кінець місяця: пропонуємо поділитися результатами. Кому й коли, вирішує take_month_reminders. */
export async function remindMonth(db: Db, now = new Date()) {
  if (!config.vapidPublicKey) return
  await db.tx(async (tx) => {
    const { rows } = await tx.query<{ id: string }>('select id from take_month_reminders($1) id', [now])
    await notify(tx, rows.map((r) => r.id), { kind: 'share', title: 'Місяць позаду', body: 'Покажи братві, що змінилося за цей місяць', url: '/app/feed?month=1', tag: 'share', from: '' }, 12 * 3600)
  })
}
