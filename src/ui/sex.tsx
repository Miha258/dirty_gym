import { Segmented } from './kit.tsx'
import { setSex, sex } from './look.ts'

/** Перше запитання: від відповіді залежать кольори, звертання й іконка */
export const AskSex = () => (
  <main className="relative grid min-h-dvh grid-rows-2">
    <button type="button" className="pick pick-her pt-safe" onClick={() => setSex('f')}>
      <img src="/her/icon.svg" alt="" className="size-20" /><span className="text-[32px] font-extrabold">Дівчина</span><span>Біло-рожева версія</span>
    </button>
    <button type="button" className="pick pick-him" onClick={() => setSex('m')}>
      <img src="/icon.svg" alt="" className="size-20" /><span className="text-[32px] font-extrabold">Хлопець</span><span>Темно-синя версія</span>
      <span className="text-[14px]">Змінити можна будь-коли</span>
    </button>
    <h1 className="pop pointer-events-none absolute top-1/2 left-1/2 m-0 -translate-1/2 rounded-full bg-white px-7 py-3 text-[20px] font-bold whitespace-nowrap text-[#3b0d26] shadow-xl">Хто ти?</h1>
  </main>
)

export const SexSwitch = () => <Segmented label="Хто ти" value={sex ?? 'm'} options={[['f', 'Дівчина'], ['m', 'Хлопець']]} onChange={setSex} />
