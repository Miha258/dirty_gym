/** Каталог вправ живе у фронтенді; серверу для рейтингу потрібні лише id, назва й тип навантаження. */
import { writeFileSync } from 'node:fs'
import { CATALOG } from '../../src/domain/catalog.ts'

const rows = CATALOG.map(({ id, name, loadType }) => ({ id, name, load_type: loadType }))
writeFileSync(new URL('../catalog.json', import.meta.url), JSON.stringify(rows, null, 2) + '\n')
console.log(`catalog.json: ${rows.length} вправ`)
