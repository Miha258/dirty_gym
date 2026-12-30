import { lazy, StrictMode, Suspense, useEffect } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter, Navigate, NavLink, Route, Routes, useLocation } from 'react-router'
import { useRegisterSW } from 'virtual:pwa-register/react'
import './index.css'
import { TodayPage } from './features/today/TodayPage.tsx'
import { startSync } from './sync/service.ts'
import { InstallOffer } from './ui/install.tsx'
import { Icon, ToastProvider, type IconName } from './ui/kit.tsx'

// Графіки важкі, тому не затримують відкриття головного екрана
const ProgressPage = lazy(() => import('./features/progress/ProgressPage.tsx').then((m) => ({ default: m.ProgressPage })))
const BodyPage = lazy(() => import('./features/body/BodyPage.tsx').then((m) => ({ default: m.BodyPage })))
const HistoryPage = lazy(() => import('./features/history/HistoryPage.tsx').then((m) => ({ default: m.HistoryPage })))
const WorkoutPage = lazy(() => import('./features/history/HistoryPage.tsx').then((m) => ({ default: m.WorkoutPage })))
const MorePage = lazy(() => import('./features/settings/MorePage.tsx').then((m) => ({ default: m.MorePage })))
const TemplatesPage = lazy(() => import('./features/settings/MorePage.tsx').then((m) => ({ default: m.TemplatesPage })))
const DumbbellsPage = lazy(() => import('./features/dumbbells/DumbbellsPage.tsx').then((m) => ({ default: m.DumbbellsPage })))
const ExercisesPage = lazy(() => import('./features/settings/MorePage.tsx').then((m) => ({ default: m.ExercisesPage })))

const TABS: [string, string, IconName][] = [['/', 'Сьогодні', 'today'], ['/progress', 'Прогрес', 'progress'], ['/body', 'Тіло', 'body'], ['/history', 'Історія', 'history'], ['/more', 'Ще', 'more']]

function App() {
  const { pathname } = useLocation()
  const { needRefresh: [needRefresh], updateServiceWorker } = useRegisterSW()
  // Фігурні дужки обов'язкові: у нових Chrome scrollTo повертає Promise, а React вважає його функцією очищення
  useEffect(() => { scrollTo(0, 0) }, [pathname])
  return (
    <>
      <Suspense fallback={null}>
        <Routes>
          <Route path="/" element={<TodayPage />} />
          <Route path="/progress" element={<ProgressPage />} />
          <Route path="/body" element={<BodyPage />} />
          <Route path="/history" element={<HistoryPage />} />
          <Route path="/history/:id" element={<WorkoutPage />} />
          <Route path="/more" element={<MorePage />} />
          <Route path="/more/templates" element={<TemplatesPage />} />
          <Route path="/more/exercises" element={<ExercisesPage />} />
          <Route path="/more/dumbbells" element={<DumbbellsPage />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </Suspense>
      {needRefresh && pathname === '/more' && <button type="button" className="btn btn-main fixed inset-x-4 bottom-24 z-20 mx-auto max-w-md" onClick={() => void updateServiceWorker(true)}>Оновити додаток</button>}
      <InstallOffer />
      <nav aria-label="Розділи" className="pb-safe fixed inset-x-0 bottom-0 z-10 border-t border-line bg-page">
        <div className="mx-auto flex h-[60px] max-w-lg">
          {TABS.map(([to, label, icon]) => (
            <NavLink key={to} to={to} end={to === '/'} className="flex flex-1 flex-col items-center justify-center gap-0.5 text-[12px] font-medium text-muted aria-[current=page]:text-ink">
              <span className="relative"><Icon name={icon} />{to === '/more' && needRefresh && <span className="absolute -top-0.5 -right-1 size-2 rounded-full bg-accent" />}</span>{label}
            </NavLink>
          ))}
        </div>
      </nav>
    </>
  )
}

// Просимо браузер не видаляти дані, коли бракує місця
void navigator.storage?.persist?.()
startSync()
createRoot(document.getElementById('root')!).render(<StrictMode><BrowserRouter><ToastProvider><App /></ToastProvider></BrowserRouter></StrictMode>)
