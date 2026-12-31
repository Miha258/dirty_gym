import { useEffect } from 'react'
import { useRegisterSW } from 'virtual:pwa-register/react'

const FRESH = 15_000
/**
 * Нова версія застосовується сама, якщо людина щойно відкрила додаток або safe каже, що переривати нічого.
 * Посеред роботи чекає на кнопку «Оновити» або наступне відкриття.
 */
export function useUpdate(safe: boolean) {
  const { needRefresh: [needRefresh], updateServiceWorker } = useRegisterSW()
  const update = () => void updateServiceWorker(true)
  useEffect(() => {
    if (needRefresh && (safe || (performance.now() < FRESH && !document.querySelector('dialog[open]') && !document.activeElement?.matches('input, textarea')))) update()
  }, [needRefresh, safe])
  return { needRefresh, update }
}
