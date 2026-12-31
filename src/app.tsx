import { lazy, StrictMode, Suspense, useEffect } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter, Link, Navigate, Route, Routes, useLocation, useNavigate } from 'react-router'
import { BASE } from './base.ts'
import { Gate } from './features/auth/Gate.tsx'
import { AskName, RequestAlert } from './features/bros/alerts.tsx'
import { pendingBro, takeBroFromLink, useBros, watchBros } from './features/bros/bros.ts'
import { MonthAlert } from './features/bros/MonthSheet.tsx'
import { refreshPush } from './features/bros/push.tsx'
import { pendingCode, takeCodeFromLink } from './features/dumbbells/groups.ts'
import { TodayPage } from './features/today/TodayPage.tsx'
import { startSync, useSync } from './sync/service.ts'
import { InstallOffer } from './ui/install.tsx'
import { Icon, ToastProvider, type IconName } from './ui/kit.tsx'
import { watchStrip } from './ui/strip.ts'
import { useUpdate } from './ui/update.ts'

// Графіки важкі, тому не затримують відкриття головного екрана
const ProgressPage = lazy(() => import('./features/progress/ProgressPage.tsx').then((m) => ({ default: m.ProgressPage })))
const BodyPage = lazy(() => import('./features/body/BodyPage.tsx').then((m) => ({ default: m.BodyPage })))
const HistoryPage = lazy(() => import('./features/history/HistoryPage.tsx').then((m) => ({ default: m.HistoryPage })))
const WorkoutPage = lazy(() => import('./features/history/HistoryPage.tsx').then((m) => ({ default: m.WorkoutPage })))
const MorePage = lazy(() => import('./features/settings/MorePage.tsx').then((m) => ({ default: m.MorePage })))
const TemplatesPage = lazy(() => import('./features/settings/MorePage.tsx').then((m) => ({ default: m.TemplatesPage })))
const DumbbellsPage = lazy(() => import('./features/dumbbells/DumbbellsPage.tsx').then((m) => ({ default: m.DumbbellsPage })))
const FeedPage = lazy(() => import('./features/bros/FeedPage.tsx').then((m) => ({ default: m.FeedPage })))
const BrosPage = lazy(() => import('./features/bros/BrosPage.tsx').then((m) => ({ default: m.BrosPage })))
const ExercisesPage = lazy(() => import('./features/settings/MorePage.tsx').then((m) => ({ default: m.ExercisesPage })))

const TABS: [string, string, IconName][] = [['/', 'Сьогодні', 'today'], ['/progress', 'Прогрес', 'progress'], ['/history', 'Історія', 'history'], ['/bros', 'Братва', 'people'], ['/feed', 'Грязь', 'feed'], ['/more', 'Ще', 'more']]
const active = (tab: string, path: string) => (tab === '/' ? path === '/' : path.startsWith(tab) || (tab === '/progress' && path === '/body') || (tab === '/feed' && path === '/dumbbells'))

function App({ needRefresh, update }: { needRefresh: boolean; update: () => void }) {
  const { pathname } = useLocation()
  // Фігурні дужки обов'язкові: у нових Chrome scrollTo повертає Promise, а React вважає його функцією очищення
  useEffect(() => { scrollTo(0, 0) }, [pathname])
  const navigate = useNavigate()
  const requests = useBros().data?.incoming.length ?? 0
  useEffect(() => {
    void refreshPush()
    // Запрошення, відкрите до входу, чекало на акаунт
    if (pendingBro()) void navigate('/bros', { replace: true })
    else if (pendingCode()) void navigate('/dumbbells', { replace: true })
    // Адреси сповіщень повні (/app/…), а маршрути всередині додатка — без /app
    return watchBros((url) => void navigate((url.startsWith(BASE) ? url.slice(BASE.length) : url) || '/'))
  // Лише один раз після входу
  }, [])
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
          <Route path="/feed" element={<FeedPage />} />
          <Route path="/dumbbells" element={<DumbbellsPage />} />
          <Route path="/bros" element={<BrosPage />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </Suspense>
      {needRefresh && pathname === '/more' && <button type="button" className="btn btn-main fixed inset-x-4 bottom-24 z-20 mx-auto max-w-md" onClick={update}>Оновити додаток</button>}
      {/* Щоб сторінка під час гортання не заїжджала під годинник */}
      <div aria-hidden className="fixed inset-x-0 top-0 z-10 h-[env(safe-area-inset-top)] bg-page" />
      <AskName />
      <RequestAlert />
      <MonthAlert />
      <nav aria-label="Розділи" className="pb-safe fixed inset-x-0 bottom-0 z-10 border-t border-line bg-page">
        <div className="mx-auto flex h-[60px] max-w-lg">
          {TABS.map(([to, label, icon]) => (
            <Link key={to} to={to} aria-current={active(to, pathname) ? 'page' : undefined} className="flex min-w-0 flex-1 flex-col items-center justify-center gap-0.5 text-[11px] font-medium text-muted min-[400px]:text-[12px] aria-[current=page]:text-ink">
              <span className="relative"><Icon name={icon} />{((to === '/more' && needRefresh) || (to === '/bros' && requests > 0)) && <span className="absolute -top-0.5 -right-1 size-2 rounded-full bg-accent" />}</span>{label}
            </Link>
          ))}
        </div>
      </nav>
    </>
  )
}

/** Service worker потрібен і на екрані входу. Там можна оновитися одразу: перервати нічого. */
function Root() {
  const { needRefresh, update } = useUpdate(!useSync().email)
  return <><Gate><App needRefresh={needRefresh} update={update} /></Gate><InstallOffer /></>
}

export function start(root: HTMLElement) {
  // Код запрошення ховаємо до перемальовування: вхід може змінити адресу
  takeBroFromLink()
  takeCodeFromLink()
  // Просимо браузер не видаляти дані, коли бракує місця
  void navigator.storage?.persist?.()
  startSync()
  watchStrip()
  createRoot(root).render(<StrictMode><BrowserRouter basename={BASE}><ToastProvider><Root /></ToastProvider></BrowserRouter></StrictMode>)
}
