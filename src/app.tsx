import { lazy, StrictMode, Suspense, useEffect } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter, Link, Navigate, Route, Routes, useLocation, useNavigate } from 'react-router'
import { BASE } from './base.ts'
import { Gate } from './features/auth/Gate.tsx'
import { AskName, RequestAlert } from './features/bros/alerts.tsx'
import { pendingBro, takeBroFromLink, useBros, watchBros } from './features/bros/bros.ts'
import { closeIdle } from './db/repo.ts'
import { MonthAlert } from './features/bros/MonthSheet.tsx'
import { refreshPush } from './features/bros/push.tsx'
import { Intro } from './features/intro.tsx'
import { TodayPage } from './features/today/TodayPage.tsx'
import { startSync, useSync } from './sync/service.ts'
import { InstallOffer } from './ui/install.tsx'
import { Icon, ToastProvider, type IconName } from './ui/kit.tsx'
import { by, sex } from './ui/look.ts'
import { AskSex } from './ui/sex.tsx'
import { useIntro } from './ui/tour.tsx'
import { watchStrip } from './ui/strip.ts'
import { useUpdate } from './ui/update.ts'

// Графіки важкі, тому не затримують відкриття головного екрана
const ProgressPage = lazy(() => import('./features/progress/ProgressPage.tsx').then((m) => ({ default: m.ProgressPage })))
const BodyPage = lazy(() => import('./features/body/BodyPage.tsx').then((m) => ({ default: m.BodyPage })))
const HistoryPage = lazy(() => import('./features/history/HistoryPage.tsx').then((m) => ({ default: m.HistoryPage })))
const WorkoutPage = lazy(() => import('./features/history/HistoryPage.tsx').then((m) => ({ default: m.WorkoutPage })))
const MorePage = lazy(() => import('./features/settings/MorePage.tsx').then((m) => ({ default: m.MorePage })))
const TemplatesPage = lazy(() => import('./features/settings/MorePage.tsx').then((m) => ({ default: m.TemplatesPage })))
const FeedPage = lazy(() => import('./features/bros/FeedPage.tsx').then((m) => ({ default: m.FeedPage })))
const BrosPage = lazy(() => import('./features/bros/BrosPage.tsx').then((m) => ({ default: m.BrosPage })))
const ExercisesPage = lazy(() => import('./features/settings/MorePage.tsx').then((m) => ({ default: m.ExercisesPage })))

/** «Грязнульок» у жіночій версії немає: туди не веде жодна кнопка, а старі адреси й сповіщення відкривають «Сестринство» */
const DIRT: [string, string, IconName][] = by([['/feed', 'Грязнульки', 'feed']], [])
const TABS: [string, string, IconName][] = [['/', 'Сьогодні', 'today'], ['/progress', 'Прогрес', 'progress'], ['/history', 'Історія', 'history'], ['/bros', by('Братва', 'Сестри'), 'people'], ...DIRT, ['/more', 'Ще', 'more']]
const active = (tab: string, path: string) => (tab === '/' ? path === '/' : path.startsWith(tab) || (tab === '/progress' && path === '/body'))

/** Параметри лишаються: «покажи свій місяць» і картка людини відкриються й тут */
const ToSisters = () => <Navigate to={{ pathname: '/bros', search: useLocation().search }} replace />

function App({ needRefresh, update }: { needRefresh: boolean; update: () => void }) {
  const { pathname } = useLocation()
  // Фігурні дужки обов'язкові: у нових Chrome scrollTo повертає Promise, а React вважає його функцією очищення
  useEffect(() => { scrollTo(0, 0) }, [pathname])
  const navigate = useNavigate()
  const { lastSync, status } = useSync()
  useEffect(() => void closeIdle(lastSync !== null && Date.now() - lastSync < 60_000), [lastSync, status])
  // Поки знайомимо з додатком, інші вікна чекають
  const quiet = useIntro() !== 'done' && pathname === '/'
  const requests = useBros().data?.incoming.length ?? 0
  useEffect(() => {
    void refreshPush()
    // Запрошення, відкрите до входу, чекало на акаунт
    if (pendingBro()) void navigate('/bros', { replace: true })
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
          <Route path="/feed" element={DIRT.length ? <FeedPage /> : <ToSisters />} />
          {/* Колись рейтинг був окремим екраном */}
          <Route path="/dumbbells" element={<Navigate to="/feed" replace />} />
          <Route path="/bros" element={<BrosPage />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </Suspense>
      {needRefresh && pathname === '/more' && <button type="button" className="btn btn-main fixed inset-x-4 bottom-24 z-20 mx-auto max-w-md" onClick={update}>Оновити додаток</button>}
      {/* Щоб сторінка під час гортання не заїжджала під годинник */}
      <div aria-hidden className="fixed inset-x-0 top-0 z-10 h-[env(safe-area-inset-top)] bg-page" />
      <Intro />
      {!quiet && <><AskName /><RequestAlert /><MonthAlert /></>}
      <nav aria-label="Розділи" className="pb-safe fixed inset-x-0 bottom-0 z-10 border-t border-line bg-page">
        <div className="relative mx-auto flex h-[60px] max-w-lg">
          <span aria-hidden className="absolute top-0 left-0 flex justify-center transition-transform duration-400 ease-[var(--spring)]" style={{ width: `${100 / TABS.length}%`, transform: `translateX(${Math.max(0, TABS.findIndex(([to]) => active(to, pathname))) * 100}%)` }}><span className="h-[3px] w-8 rounded-b-full bg-accent-text" /></span>
          {TABS.map(([to, label, icon]) => (
            <Link key={to} to={to} data-tour={to} aria-current={active(to, pathname) ? 'page' : undefined} className="flex min-w-0 flex-1 flex-col items-center justify-center gap-0.5 text-[11px] font-medium text-muted transition-colors min-[400px]:text-[12px] aria-[current=page]:text-ink">
              <span className={`relative ${active(to, pathname) ? 'pop' : ''}`}><Icon name={icon} />{((to === '/more' && needRefresh) || (to === '/bros' && requests > 0)) && <span className="absolute -top-0.5 -right-1 size-2 rounded-full bg-accent" />}</span>{label}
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
  // Відповідь перезавантажує сторінку. Service worker до неї не ставимо: WebKit губить його кеш, якщо перезавантажити посеред встановлення.
  if (!sex) return createRoot(root).render(<StrictMode><AskSex /></StrictMode>)
  // Просимо браузер не видаляти дані, коли бракує місця
  void navigator.storage?.persist?.()
  startSync()
  watchStrip()
  createRoot(root).render(<StrictMode><BrowserRouter basename={BASE}><ToastProvider><Root /></ToastProvider></BrowserRouter></StrictMode>)
}
