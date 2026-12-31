export const isScore = (n: unknown): n is number => Number.isInteger(n) && (n as number) >= 0 && (n as number) <= 10

interface Rated { average: number; votes: number; created_at: string }
/** Від найвищої середньої оцінки. Однакова середня — спільне місце, вище стоїть та, яку оцінили більше разів. Без оцінок — у кінці й без місця. */
export function rank<T extends Rated>(rows: T[]): (T & { place: number | null })[] {
  const list = rows.map((r) => ({ ...r, place: (r.votes ? 1 : null) as number | null })).sort((a, b) => Number(!a.votes) - Number(!b.votes) || b.average - a.average || b.votes - a.votes || a.created_at.localeCompare(b.created_at))
  list.forEach((r, i) => { if (i && r.votes) r.place = r.average === list[i - 1].average ? list[i - 1].place : i + 1 })
  return list
}
