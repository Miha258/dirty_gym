import type { DumbbellRow } from './types.ts'

export const isScore = (n: unknown): n is number => Number.isInteger(n) && (n as number) >= 0 && (n as number) <= 10

interface Rated { average: number; votes: number; created_at: string }
/** Від найвищої середньої оцінки. Однакова середня — спільне місце, вище стоїть та, яку оцінили більше разів. */
export function rank<T extends Rated>(rows: T[]): (T & { place: number })[] {
  const list = rows.map((r) => ({ ...r, place: 1 })).sort((a, b) => b.average - a.average || b.votes - a.votes || a.created_at.localeCompare(b.created_at))
  list.forEach((r, i) => { if (i) r.place = r.average === list[i - 1].average ? list[i - 1].place : i + 1 })
  return list
}
export const rankDumbbells = (rows: DumbbellRow[]) =>
  rank(rows.map((r) => ({ ...r, votes: r.scores.length, average: r.scores.length ? r.scores.reduce((a, b) => a + b, 0) / r.scores.length : 0 })))
