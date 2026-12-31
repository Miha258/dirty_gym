import { lively } from './confetti.ts'
import { CartesianGrid, ComposedChart, LabelList, Line, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { day, num } from './format.ts'

export interface TrendPoint { date: string; value: number; avg?: number }

/** Лінія в часі. Якщо є avg, значення стають точками, а лінією йде середнє. */
export function TrendChart({ points, unit, name, digits = 1 }: { points: TrendPoint[]; unit: string; name: string; digits?: number }) {
  const data = points.map((p) => ({ ...p, t: new Date(p.date.length === 10 ? `${p.date}T12:00` : p.date).getTime() }))
  const hasAvg = points.some((p) => p.avg !== undefined)
  const last = data.length - 1
  const fmt = (n: number) => `${num(n, digits)}${unit && ` ${unit}`}`
  const lineKey = hasAvg ? 'avg' : 'value'
  return (
    <figure className="m-0">
      {hasAvg && (
        <figcaption className="mb-2 flex gap-4 text-[13px] text-muted">
          <span className="flex items-center gap-1.5"><span className="size-2 rounded-full bg-muted" />{name}</span>
          <span className="flex items-center gap-1.5"><span className="h-0.5 w-4 rounded bg-[var(--series-1)]" />Середнє за 7 днів: <strong className="text-ink">{fmt(points[last].avg!)}</strong></span>
        </figcaption>
      )}
      <div className="h-56" role="img" aria-label={`${name}: графік, ${points.length} точок, останнє значення ${points.length ? fmt(points[last].value) : 'немає'}`}>
        <ResponsiveContainer width="100%" height="100%">
          <ComposedChart data={data} margin={{ top: 22, right: 26, bottom: 0, left: 0 }}>
            <CartesianGrid vertical={false} stroke="var(--line)" />
            <XAxis dataKey="t" type="number" scale="time" domain={['dataMin', 'dataMax']} tickFormatter={(t) => day(new Date(t).toISOString())} tick={{ fill: 'var(--muted)', fontSize: 12 }} tickLine={false} axisLine={{ stroke: 'var(--axis)' }} minTickGap={36} />
            <YAxis width={44} domain={['auto', 'auto']} tick={{ fill: 'var(--muted)', fontSize: 12 }} tickFormatter={(v) => num(v, 2)} tickLine={false} axisLine={false} tickCount={5} />
            <Tooltip cursor={{ stroke: 'var(--axis)' }} isAnimationActive={false} content={({ active, payload }) => {
              const p = active && (payload?.[0]?.payload as TrendPoint | undefined)
              if (!p) return null
              return (
                <div className="rounded-xl border border-line bg-raised px-3 py-2 text-[14px]">
                  <div><strong>{fmt(p.value)}</strong> <span className="text-muted">{name.toLowerCase()}</span></div>
                  {p.avg !== undefined && <div><strong>{fmt(p.avg)}</strong> <span className="text-muted">середнє</span></div>}
                  <div className="text-muted">{day(p.date)}</div>
                </div>
              )
            }} />
            {hasAvg && <Line dataKey="value" stroke="none" isAnimationActive={false} dot={{ r: 4, fill: 'var(--muted)', stroke: 'var(--surface)', strokeWidth: 2 }} activeDot={{ r: 5, fill: 'var(--muted)' }} />}
            <Line dataKey={lineKey} type="linear" stroke="var(--series-1)" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" isAnimationActive={lively()} animationDuration={700} animationEasing="ease-out"
              dot={hasAvg ? false : { r: 4, fill: 'var(--series-1)', stroke: 'var(--surface)', strokeWidth: 2 }} activeDot={{ r: 5, stroke: 'var(--surface)', strokeWidth: 2 }}>
              <LabelList dataKey={lineKey} content={({ x, y, value, index }) => index === last && !hasAvg ? <text x={Number(x)} y={Number(y) - 10} textAnchor="end" fontSize={13} fontWeight={650} fill="var(--ink)">{num(Number(value), digits)}</text> : null} />
            </Line>
          </ComposedChart>
        </ResponsiveContainer>
      </div>
      <details className="mt-1">
        <summary className="flex min-h-11 cursor-pointer items-center text-[14px] text-muted underline underline-offset-4">Показати таблицею</summary>
        <table className="w-full text-[14px]">
          <thead><tr className="text-left text-muted"><th className="py-1 font-medium">Дата</th><th className="font-medium">{name}</th>{hasAvg && <th className="font-medium">Середнє</th>}</tr></thead>
          <tbody>{[...points].reverse().map((p) => <tr key={p.date} className="border-t border-line tabular-nums"><td className="py-1.5">{day(p.date)}</td><td>{fmt(p.value)}</td>{hasAvg && <td>{p.avg !== undefined && fmt(p.avg)}</td>}</tr>)}</tbody>
        </table>
      </details>
    </figure>
  )
}

export type Range = '1' | '3' | '12'
export const RANGES = [['1', '1 міс'], ['3', '3 міс'], ['12', '12 міс']] as const satisfies readonly (readonly [Range, string])[]
export function rangeStart(r: Range): Date {
  const d = new Date()
  d.setMonth(d.getMonth() - Number(r))
  return d
}
