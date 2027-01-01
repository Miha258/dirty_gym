import { config } from '../common/config.js'
import type { Db } from '../common/db.js'
import { notify } from '../push/send.js'

/** Нагадування про тренування за планом. Кому й коли, вирішує take_training_reminders. */
export async function remindTraining(db: Db, now = new Date()) {
  if (!config.vapidPublicKey) return
  await db.tx(async (tx) => {
    const { rows } = await tx.query<{ id: string; title: string | null; at: string; lead: number }>('select * from take_training_reminders($1)', [now])
    for (const r of rows) {
      const what = r.title ? `: ${r.title}` : ''
      await notify(tx, [r.id], {
        kind: 'plan', title: r.lead ? `Тренування о ${r.at.slice(0, 5)}${what}` : `Час тренуватись${what}`,
        body: r.lead ? 'Збирай речі в зал!' : 'Прийдеш у зал — натисни «Почати тренування».', url: '/app', tag: 'plan', from: '',
      }, 3600)
    }
  })
}
