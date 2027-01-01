/** Чия версія: жіноча (біло-рожева) чи чоловіча (синя). Живе лише на пристрої, на сервер стать не йде. */
export type Sex = 'f' | 'm'
export type Theme = 'dark' | 'light'

// Тести в Node обходяться без localStorage
const saved = globalThis.localStorage?.getItem('sex')
/** null — людину ще не питали */
export const sex: Sex | null = saved === 'f' || saved === 'm' ? saved : null
const her = sex === 'f'

/** Звертання: by('вийшов', 'вийшла') */
export const by = <T>(him: T, she: T): T => (her ? she : him)
/** Сервер статі не знає й пише «братва». Ті самі заміни в public/push-sw.js */
const SISTERS = [['твоїй братві', 'твоєму сестринстві'], ['окажи братві', 'окажи сестрам'], ['братву', 'сестринство'], ['братві', 'сестринстві']]
export const sisters = (text: string) => (her ? SISTERS.reduce((t, [a, b]) => t.replaceAll(a, b), text) : text)
export const LOGO = by('/icon.svg', '/her/icon.svg')
export const APP_ICON = by('/icon-192.png', '/her/icon-192.png')

/** Жіноча версія типово світла, чоловіча темна. Те саме робить скрипт в index.html, щоб екран не блимав. */
const theme = (): Theme => (localStorage.getItem('theme') as Theme | null) ?? by('dark', 'light')
const PAGE = { dark: by('#071229', '#1d0a16'), light: by('#edf3ff', '#fff3f8') }
export function applyTheme(t: Theme) {
  localStorage.setItem('theme', t)
  paint()
}
function paint() {
  document.documentElement.dataset.theme = theme()
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', PAGE[theme()])
}

/** Тексти рахуються один раз під час запуску, а браузер читає маніфест з іконкою, коли відкриває сторінку. Тому перезапускаємо. */
export function setSex(s: Sex) {
  if (s === sex) return
  localStorage.setItem('sex', s)
  // Кожна версія починає зі своєї типової теми
  if (sex || s === 'f') localStorage.removeItem('theme')
  location.reload()
}

/** Викликати до першого малювання */
export function startLook() {
  paint()
  if (her) {
    const link = (rel: string, href: string) => document.querySelector(`link[rel="${rel}"]`)?.setAttribute('href', href)
    link('manifest', '/her/app.webmanifest')
    link('icon', LOGO)
    link('apple-touch-icon', '/her/apple-touch-icon.png')
  }
  // Service worker не бачить localStorage, а сповіщення мають говорити так само, як додаток
  void globalThis.caches?.open('look').then(async (c) => {
    // Не переписуємо щоразу: сповіщення може прийти саме в мить заміни
    if (!!(await c.match('/her')) !== her) await (her ? c.put('/her', new Response('1')) : c.delete('/her'))
  }).catch(() => {})
}
