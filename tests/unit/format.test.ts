import { expect, it } from 'vitest'
import { seen } from '../../src/ui/format.ts'

it('останній захід: хвилини, години, далі дата з часом', () => {
  const now = new Date(2027, 0, 2, 12).getTime()
  const at = (min: number) => seen(new Date(now - min * 60_000).toISOString(), now)
  expect([at(0), at(5), at(125), at(1439)]).toEqual(['щойно', '5 хв тому', '2 год тому', '23 год тому'])
  expect(at(1441)).toBe('1 січ. о 11:59')
})
