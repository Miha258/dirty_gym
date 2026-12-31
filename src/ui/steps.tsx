import { steps } from './install-state.ts'

export const Steps = () => (
  <ol className="space-y-3 text-left">{steps.map((s, i) => <li key={s} className="flex gap-3"><span className="grid size-7 flex-none place-items-center rounded-full bg-raised text-[14px] font-bold">{i + 1}</span><span className="pt-0.5">{s}</span></li>)}</ol>
)
