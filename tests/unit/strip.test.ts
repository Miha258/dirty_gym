import { expect, it } from 'vitest'
import { strip } from '../../src/ui/strip.ts'

it('порожня смуга внизу iPhone', () => {
  expect(strip(874, 812, 62), 'iPhone 16 Pro: сторінка коротша на висоту годинника').toBe(62)
  expect(strip(874, 874, 62), 'сторінка на весь екран').toBe(0)
  expect(strip(874, 812, 0), 'сторінка під годинником: смуга вгорі, відступ унизу потрібен').toBe(0)
  expect(strip(874, 500, 62), 'відкрита клавіатура').toBe(0)
  expect(strip(667, 667, 0), 'iPhone без вирізу').toBe(0)
})
