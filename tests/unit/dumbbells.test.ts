import 'fake-indexeddb/auto'
import { beforeEach, expect, test } from 'vitest'
import { db } from '../../src/db/db.ts'
import { dumbbells, exportData, importData, wipeLocal } from '../../src/db/repo.ts'
import { rank } from '../../src/domain/dumbbells.ts'

const photo = 'data:image/jpeg;base64,AAAA'
const row = (id: string, scores: number[]) => ({ id, name: id, photo, scores, created_at: `2026-01-01T00:00:0${id.length}.000Z`, updated_at: '2026-01-01T00:00:00.000Z' })
beforeEach(wipeLocal)

test('рейтинг за середньою, однакова середня ділить місце, без оцінок — у кінці', () => {
  const post = (id: string, average: number, votes: number) => ({ id, average, votes, created_at: '2026-01-01' })
  const r = rank([post('a', 0, 1), post('bb', 8, 1), post('eeeee', 0, 0), post('ccc', 8, 2), post('dddd', 10, 1)])
  expect(r.map((x) => [x.id, x.average, x.place])).toEqual([['dddd', 10, 1], ['ccc', 8, 2], ['bb', 8, 2], ['a', 0, 4], ['eeeee', 0, null]])
})

test('резервна копія зберігає фото, а зіпсована нічого не змінює', async () => {
  await db.dumbbells.add(row('Гумова', [7]))
  const before = await dumbbells()
  const json = await exportData()
  await wipeLocal()
  expect(await db.dumbbells.count()).toBe(0)
  expect(await importData(json)).toBe(1)
  expect(await dumbbells()).toEqual(before)
  expect(await importData(json)).toBe(0)
  for (const bad of [{ scores: [11] }, { scores: [] }, { photo: 'https://example.com/a.jpg' }]) {
    const copy = JSON.parse(json)
    copy.data.dumbbells = [{ ...before[0], id: 'x', ...bad }]
    await expect(importData(JSON.stringify(copy))).rejects.toThrow('Пошкоджений')
  }
  expect(await dumbbells()).toEqual(before)
})
