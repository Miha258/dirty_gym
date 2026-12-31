import { useEffect, useRef } from 'react'
import { useRegisterSW } from 'virtual:pwa-register/react'

const FRESH = 15_000
const AWAY = 60_000
/**
 * Нова версія застосовується сама, якщо людина щойно відкрила додаток чи повернулась у нього,
 * або safe каже, що переривати нічого. Посеред роботи чекає на кнопку «Оновити» або наступне повернення.
 */
export function useUpdate(safe: boolean) {
  const registration = useRef<ServiceWorkerRegistration>(undefined)
  const opened = useRef(performance.timeOrigin)
  const { needRefresh: [needRefresh], updateServiceWorker } = useRegisterSW({ onRegisteredSW: (_url, r) => { registration.current = r } })
  const update = () => void updateServiceWorker(true)
  useEffect(() => {
    const apply = () => {
      if (needRefresh && (safe || (Date.now() - opened.current < FRESH && !document.querySelector('dialog[open]') && !document.activeElement?.matches('input, textarea')))) update()
    }
    apply()
    // iPhone днями тримає відкриту сторінку в пам'яті й сам нову версію не шукає
    let left = document.visibilityState === 'hidden' ? Date.now() : Infinity
    const seen = () => {
      if (document.visibilityState === 'hidden') return void (left = Date.now())
      if (Date.now() - left < AWAY) return
      opened.current = Date.now()
      apply()
      void registration.current?.update().catch(() => {})
    }
    document.addEventListener('visibilitychange', seen)
    return () => document.removeEventListener('visibilitychange', seen)
  }, [needRefresh, safe])
  return { needRefresh, update }
}
