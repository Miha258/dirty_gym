import { createServer } from 'node:http'
import { expect, test, type Browser, type Page } from '@playwright/test'
import { API, type Client, quickUser, uniqueEmail } from '../integration/helpers.ts'

test.skip(!process.env.E2E_URL || !API, 'потрібен сервер: docker compose up, API_TEST_URL і E2E_URL')

async function phone(browser: Browser, name: string, at: [number, number] = [50.4501, 30.5234]) {
  const user = await quickUser()
  await user.call('PUT', '/api/bros/me', { name })
  const context = await browser.newContext({ geolocation: { latitude: at[0], longitude: at[1] }, permissions: ['geolocation'] })
  const [key, value] = user.cookie.split('=')
  await context.addCookies([{ name: key, value, url: process.env.E2E_URL! }])
  const page = await context.newPage()
  page.setDefaultTimeout(10_000)
  page.on('dialog', (d) => void d.accept())
  return { page, user, context }
}
const fits = async (p: Page) => expect(await p.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0)
const bro = async (a: Client, b: Client) => { await a.call('POST', '/api/bros/requests', { code: (await b.call('GET', '/api/bros')).me.code }); await b.call('POST', `/api/bros/requests/${a.id}/accept`, {}) }

test('посилання → заявка → вікно в іншого → дашборд, прев’ю, зал', async ({ browser }, info) => {
  test.setTimeout(90_000)
  const shot = async (p: Page, name: string) => { await fits(p); await p.screenshot({ path: `test-results/shots/${info.project.name}-bros-${name}.png` }) }
  const [{ page: a, user: ua }, { page: b, user: ub }] = await Promise.all([phone(browser, 'Міша'), phone(browser, 'Петро')])
  if (info.project.name === 'android') await a.setViewportSize({ width: 360, height: 640 })
  await a.goto('/app')
  await a.getByRole('link', { name: 'Братва' }).click()
  await expect(a.getByText('Братви ще немає')).toBeVisible()
  await shot(a, 'empty')
  const code = (await ua.call('GET', '/api/bros')).me.code

  await b.goto(`/app/bros#add=${code}`)
  await expect(b.getByRole('dialog', { name: 'Додати Міша в братву?' })).toBeVisible()
  expect(b.url()).not.toContain(code)
  await b.getByRole('button', { name: 'Надіслати заявку' }).click()
  await expect(b.getByText('Заявку надіслано. Міша має її прийняти')).toBeVisible()
  await expect(b.getByText('Ще не прийняли твою заявку')).toBeVisible()

  // Міша на іншому екрані, вікно з'являється саме
  await a.getByRole('link', { name: 'Історія' }).click()
  const alert = a.getByRole('dialog', { name: 'Петро хоче в братву' })
  await expect(alert).toBeVisible({ timeout: 20_000 })
  await shot(a, 'request')
  await alert.getByRole('button', { name: 'Прийняти' }).click()
  await expect(alert).toHaveCount(0)

  const now = Date.now()
  const iso = (t: number) => new Date(t).toISOString()
  const set = (id: string, exercise_id: string, weight: number, days: number) => ({ id, workout_id: `w${days}`, workout_exercise_id: 'we', exercise_id, position: 0, weight, reps: 5, is_warmup: false, bodyweight: null, created_at: iso(now - days * 86_400_000), updated_at: iso(now), deleted_at: null })
  await ub.call('POST', '/api/sync/push', { table: 'sets', rows: [set('1', 'bench-press', 100, 0), set('2', 'squat', 140, 2), set('3', 'squat', 130, 20)] })
  await ub.call('PUT', '/api/bros/month', { weight_from: 80, weight_to: 82.5, workouts: 3, lifts: [{ name: 'Присідання зі штангою', from: 140, to: 163.3 }] })
  await b.getByRole('link', { name: 'Сьогодні' }).click()
  await b.getByRole('button', { name: 'Я в залі' }).click()
  await expect(b.getByText('Ти в залі', { exact: true })).toBeVisible()
  await shot(b, 'gym')

  await a.getByRole('link', { name: 'Сьогодні' }).click()
  await expect(a.getByText('Зараз у залі: Петро')).toBeVisible({ timeout: 20_000 })
  await a.getByRole('link', { name: 'Братва' }).click()
  await expect(a.getByRole('region', { name: 'Моя братва' })).toContainText(/Петро.*у залі з/)
  await shot(a, 'list')
  await a.getByRole('button', { name: 'Дашборд' }).click()
  await expect(a.getByRole('list', { name: 'Статистика братви' }).getByRole('listitem')).toHaveText([/^1Петро2/, /^2Міша \(ти\)0/])
  await shot(a, 'dashboard')
  await a.getByRole('button', { name: /Петро/ }).click()
  const card = a.getByRole('dialog', { name: 'Петро' })
  await expect(card).toContainText(/Зараз у залі.*Присідання.*163,3.*Жим лежачи.*116,7.*Вага тіла.*\+2,5/s)
  await shot(a, 'person')
  await card.getByRole('button', { name: 'Прибрати з братви' }).click()
  await expect(card).toHaveCount(0)
  await a.getByRole('button', { name: 'Люди' }).click()
  await expect(a.getByText('Братви ще немає')).toBeVisible()
  await b.getByRole('button', { name: 'Я вийшов із залу' }).click()
  await expect(b.getByRole('button', { name: 'Я в залі' })).toBeVisible()
})

test('братва поруч: двоє з відкритим екраном бачать одне одного', async ({ browser }, info) => {
  // Android і iPhone тестуються паралельно, тому в різних містах
  const lat = (info.project.name === 'android' ? 48 : 46) + Math.random()
  const [{ page: a }, { page: b }] = await Promise.all([phone(browser, 'Аня', [lat, 24.03]), phone(browser, 'Богдан', [lat + 0.0005, 24.03])])
  for (const p of [a, b]) { await p.goto('/app/bros'); await p.getByRole('button', { name: 'Братва поруч' }).click() }
  await expect(a.getByRole('dialog').getByText('Богдан')).toBeVisible({ timeout: 15_000 })
  await a.screenshot({ path: `test-results/shots/${info.project.name}-bros-nearby.png` })
  await a.getByRole('dialog').getByRole('button', { name: 'Додати' }).click()
  await expect(a.getByText('заявку надіслано')).toBeVisible()
  await b.getByRole('dialog', { name: 'Братва поруч' }).getByRole('button', { name: 'Прийняти' }).click({ timeout: 15_000 }).catch(() => {})
  await expect(b.getByText('Аня хоче в братву').or(b.getByText('у братві'))).toBeVisible({ timeout: 20_000 })
})

test('прогрес за місяць: бачу, що публікую, і можу прибрати рядок', async ({ browser }, info) => {
  const { page, user } = await phone(browser, 'Оля')
  const now = Date.now()
  const at = (d: number) => new Date(now - d * 86_400_000).toISOString()
  const base = (id: string) => ({ id, updated_at: at(0), deleted_at: null })
  const push = (table: string, rows: object[]) => user.call('POST', '/api/sync/push', { table, rows })
  await push('workouts', [35, 2].map((d) => ({ ...base(`w${d}`), name: 'Т', started_at: at(d), finished_at: at(d) })))
  await push('workout_exercises', [35, 2].map((d) => ({ ...base(`we${d}`), workout_id: `w${d}`, exercise_id: 'bench-press', position: 0 })))
  await push('sets', [[35, 60], [2, 65]].map(([d, w]) => ({ ...base(`s${d}`), workout_id: `w${d}`, workout_exercise_id: `we${d}`, exercise_id: 'bench-press', position: 0, weight: w, reps: 1, is_warmup: false, bodyweight: null, created_at: at(d) })))
  await push('body_weights', [[32, 58], [1, 59.5]].map(([d, w]) => ({ ...base(at(d).slice(0, 10)), weight: w })))
  await page.goto('/app/more')
  await expect(page.getByText(/Синхронізовано о/)).toBeVisible()
  await page.getByRole('link', { name: 'Братва' }).click()
  await page.getByRole('button', { name: 'Мій прогрес за місяць' }).click()
  const sheet = page.getByRole('dialog', { name: 'Мій прогрес за місяць' })
  await expect(sheet).toContainText(/Вага тіла.*\+1,5.*Жим лежачи.*\+5/s)
  await page.screenshot({ path: `test-results/shots/${info.project.name}-bros-month.png` })
  await sheet.getByRole('checkbox', { name: /Вага тіла/ }).uncheck()
  await sheet.getByRole('button', { name: 'Показати братві' }).click()
  await expect(sheet).toHaveCount(0)
  expect((await user.call('GET', `/api/bros/people/${user.id}`)).post).toMatchObject({ weight_from: null, weight_to: null, lifts: [{ name: 'Жим лежачи', from: 60, to: 65 }] })
})

test('стрічка в «Грязнульках» і пропозиція поділитися наприкінці місяця', async ({ browser }, info) => {
  test.setTimeout(60_000)
  const shot = async (p: Page, name: string) => { await fits(p); await p.screenshot({ path: `test-results/shots/${info.project.name}-feed-${name}.png` }) }
  const [{ page: a, user: ua }, { page: b, user: ub }] = await Promise.all([phone(browser, 'Міша'), phone(browser, 'Петро')])
  await bro(ua, ub)
  if (info.project.name === 'android') await b.setViewportSize({ width: 360, height: 640 })
  // Перше число поточного місяця: підсумок пропонується за минулий
  const now = new Date(new Date().getFullYear(), new Date().getMonth(), 1, 12).getTime()
  const at = (h: number) => new Date(now - h * 3_600_000).toISOString()
  const base = (id: string) => ({ id, updated_at: at(0), deleted_at: null })
  const push = (table: string, rows: object[]) => ua.call('POST', '/api/sync/push', { table, rows })
  const days = [240, 26]
  const lifts = [['bench-press', 100, 5], ['squat', 140, 5], ['deadlift', 180, 3], ['pull-up', 10, 8]] as const
  await push('workouts', days.map((h) => ({ ...base(`w${h}`), name: 'Верх', started_at: at(h), finished_at: at(h - 1) })))
  await push('workout_exercises', days.flatMap((h) => lifts.map(([id], i) => ({ ...base(`e${h}${i}`), workout_id: `w${h}`, exercise_id: id, position: i }))))
  await push('sets', days.flatMap((h, d) => lifts.map(([id, w, r], i) => ({ ...base(`s${h}${i}`), workout_id: `w${h}`, workout_exercise_id: `e${h}${i}`, exercise_id: id, position: 0, weight: w + (i < 1 ? d * 5 : 0), reps: r, is_warmup: false, bodyweight: id === 'pull-up' ? 83.4 : null, created_at: at(h - 0.5) }))))

  await a.clock.setFixedTime(now)
  await a.goto('/app')
  const alert = a.getByRole('dialog', { name: 'Покажи братві свій місяць' })
  await expect(alert).toContainText(/Підсумок:.*Жим лежачи.*\+5,8/s, { timeout: 20_000 })
  await shot(a, 'alert')
  await alert.getByRole('button', { name: 'Не зараз' }).click()
  await a.reload()
  await expect(a.getByRole('button', { name: 'Я в залі' })).toBeVisible()
  await a.getByRole('link', { name: 'Грязнульки' }).click()
  await expect(a.getByText('Постів ще немає'), 'тренування лише в історії').toBeVisible()
  await expect(alert, 'раз на місяць').toHaveCount(0)
  // Сповіщення відкриває вікно навіть після «Не зараз»
  await a.goto('/app/feed?month=1')
  await alert.getByRole('button', { name: 'Показати братві' }).click()
  await expect(alert).toHaveCount(0)
  await expect(a.getByRole('article', { name: 'Міша: підсумок місяця' })).toBeVisible()
  await a.getByLabel('Фото або відео з галереї').setInputFiles('public/icon-512.png')
  await a.getByLabel('Назва грязнульки').fill('Тако після залу')
  // Своя оцінка необов'язкова: повторний дотик її знімає
  const ten = a.getByRole('button', { name: 'Оцінка 10', exact: true })
  await ten.click()
  await ten.click()
  await expect(ten).toHaveAttribute('aria-pressed', 'false')
  await expect(a.getByLabel('Коментар до оцінки'), 'коментар лише разом з оцінкою').toHaveCount(0)
  await ten.click()
  await expect(a.getByLabel('Коментар до оцінки'), 'форма сама докручує до поля').toBeInViewport({ ratio: 1 })
  await a.getByLabel('Коментар до оцінки').fill('Соус тече по лікоть')
  await shot(a, 'new')
  await a.getByRole('button', { name: 'Запостити' }).click()
  const own = a.getByRole('article', { name: 'Міша: Тако після залу' })
  await expect(own).toContainText('Ще без оцінок · автор: 10')
  await expect(own.getByRole('button', { name: 'Оцінити' }), 'своє не оціниш').toHaveCount(0)
  await expect(own.getByRole('list', { name: 'Коментарі' })).toHaveText('Міша (автор) 10 Соус тече по лікоть')

  await b.goto('/app')
  await b.getByRole('link', { name: 'Грязнульки' }).click()
  const cards = b.getByRole('list', { name: 'Пости' }).getByRole('article')
  await expect(cards).toHaveCount(2)
  await expect(cards.nth(1)).toContainText(/Міша.*Підсумок:.*Жим лежачи/s)
  expect(await cards.nth(0).locator('img').evaluate((i: HTMLImageElement) => i.decode().then(() => i.naturalWidth))).toBeGreaterThan(0)
  await shot(b, 'list')
  await cards.nth(0).getByRole('button', { name: 'Оцінити' }).click()
  const save = b.getByRole('button', { name: 'Зберегти оцінку' })
  await expect(save).toBeDisabled()
  await b.getByRole('button', { name: 'Оцінка 4', exact: true }).click()
  await expect(save, 'кнопку видно без прокрутки').toBeInViewport({ ratio: 1 })
  await b.getByLabel('Коментар до оцінки').fill('Замало м’яса')
  await save.click()
  await expect(cards.nth(0)).toContainText('4 · 1 оцінка · автор: 10')
  // Повторна оцінка замінює першу, а не додається
  await cards.nth(0).getByRole('button', { name: 'Твоя: 4' }).click()
  await expect(b.getByRole('button', { name: 'Оцінка 4', exact: true })).toHaveAttribute('aria-pressed', 'true')
  await expect(b.getByLabel('Коментар до оцінки')).toHaveValue('Замало м’яса')
  await expect(b.getByRole('dialog').getByRole('listitem')).toHaveText(['Міша (автор) 10 Соус тече по лікоть', 'Петро (ти) 4 Замало м’яса'])
  await shot(b, 'rate')
  await b.getByRole('button', { name: 'Оцінка 9', exact: true }).click()
  await b.getByLabel('Коментар до оцінки').fill('Розкуштував')
  await save.click()
  await expect(cards.nth(0)).toContainText('9 · 1 оцінка · автор: 10')
  await expect(cards.nth(0).getByRole('listitem')).toHaveText([/автор/, 'Петро (ти) 9 Розкуштував'])
  await cards.nth(0).scrollIntoViewIfNeeded()
  await shot(b, 'comments')
  await expect(b.getByRole('list', { name: 'Рейтинг' }).getByRole('listitem')).toHaveText([/^1Тако після залу.*Міша · 1 оцінка, твоя 99$/])
  // Без оцінок фото в топ не потрапляє, але в усьому рейтингу є
  await expect(b.getByRole('button', { name: 'Весь рейтинг' })).toHaveCount(0)
  await b.getByLabel('Фото або відео з галереї').setInputFiles('public/icon-512.png')
  await b.getByLabel('Назва грязнульки').fill('Гиря')
  await b.getByRole('button', { name: 'Запостити' }).click()
  await expect(cards).toHaveCount(3)
  await expect(b.getByRole('region', { name: 'Топ грязнульок' }).getByRole('listitem')).toHaveCount(1)
  await b.evaluate(() => scrollTo(0, 0))
  await shot(b, 'rating')
  await b.getByRole('button', { name: 'Весь рейтинг' }).click()
  await b.getByRole('dialog', { name: 'Рейтинг грязнульок' }).getByRole('button', { name: /Гиря/ }).click()
  await expect(b.getByRole('dialog', { name: 'Гиря' })).toContainText('Це твоє фото, його оцінює братва')
  await expect(b.getByRole('dialog')).toHaveCount(1)
  await b.getByRole('button', { name: 'Закрити' }).click()
  await cards.nth(2).getByRole('button', { name: /Міша/ }).click()
  await expect(b.getByRole('dialog', { name: 'Міша' })).toContainText('Силові')
})

test('відео в грязнульках: завантажити, подивитися, оцінити', async ({ browser }, info) => {
  const [{ page: a, user: ua }, { page: b, user: ub }] = await Promise.all([phone(browser, 'Міша'), phone(browser, 'Петро')])
  await bro(ua, ub)
  if (info.project.name === 'android') await a.setViewportSize({ width: 360, height: 640 })
  const shot = async (p: Page, name: string) => { await fits(p); await p.screenshot({ path: `test-results/shots/${info.project.name}-video-${name}.png` }) }
  await a.goto('/app/feed')
  await a.getByLabel('Відео з камери').setInputFiles('tests/fixtures/clip.mov')
  await a.getByLabel('Назва грязнульки').fill('Соус тече')
  await expect(a.getByLabel('Нове відео')).toHaveAttribute('poster', /^data:image\/jpeg/)
  await shot(a, 'new')
  // Зв'язок зник уже після завантаження: повтор не надсилає файл удруге
  let uploads = 0
  a.on('request', (r) => { if (r.url().endsWith('/dirt/videos')) uploads++ })
  await a.route(/\/api\/dirt$/, (r) => (r.request().method() === 'POST' ? r.abort() : r.continue()), { times: 1 })
  await a.getByRole('button', { name: 'Запостити' }).click()
  await expect(a.getByRole('dialog').getByRole('alert')).toBeVisible()
  await a.getByRole('button', { name: 'Запостити' }).click()
  const own = a.getByRole('article', { name: 'Міша: Соус тече' })
  await expect(own.getByRole('button', { name: 'Відкрити' })).toBeVisible()
  expect(uploads).toBe(1)

  await b.goto('/app/feed')
  const video = b.getByRole('article', { name: 'Міша: Соус тече' }).locator('video')
  await expect(video).toBeVisible()
  await shot(b, 'feed')
  // Справжнє відтворення з сервера, разом із перемоткою
  const played = await video.evaluate(async (v: HTMLVideoElement) => {
    v.muted = true
    await v.play()
    await new Promise<void>((ok) => { v.ontimeupdate = () => v.currentTime > 0.3 && ok() })
    v.currentTime = 1.5
    await new Promise((ok) => { v.onseeked = ok })
    v.pause()
    return [v.videoWidth, v.videoHeight, Math.round(v.duration), v.currentTime >= 1.4]
  })
  expect(played).toEqual([240, 320, 2, true])
  await b.getByRole('button', { name: 'Оцінити' }).click()
  await b.getByRole('button', { name: 'Оцінка 8', exact: true }).click()
  await b.getByRole('button', { name: 'Зберегти оцінку' }).click()
  await expect(b.getByRole('region', { name: 'Топ грязнульок' })).toContainText('Соус тече')
  await shot(b, 'top')
  await own.getByRole('button', { name: 'Відкрити' }).click()
  await a.getByRole('button', { name: 'Видалити' }).click()
  await expect(own).toHaveCount(0)
})

test('вхід через Google з іншого сайту: cookie приходить, код запрошення не губиться', async ({ browser }) => {
  let nonce = ''
  const email = uniqueEmail('google-ui')
  const google = createServer((req, res) => {
    const u = new URL(req.url!, 'http://x')
    if (u.pathname === '/auth') {
      nonce = u.searchParams.get('nonce')!
      return void res.writeHead(302, { location: `${u.searchParams.get('redirect_uri')}?${new URLSearchParams({ code: 'c', state: u.searchParams.get('state')! })}` }).end()
    }
    const claims = { iss: 'https://accounts.google.com', aud: 'local-client', exp: Date.now() / 1000 + 600, nonce, sub: email, email, email_verified: true, given_name: 'Гуглик' }
    res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ id_token: `e.${Buffer.from(JSON.stringify(claims)).toString('base64url')}.x` }))
  })
  // Порт один на всі паралельні тести: чекаємо, поки звільниться
  for (let i = 0; ; i++) {
    const ok = await new Promise<boolean>((r) => { google.once('error', () => r(false)); google.listen(39556, () => r(true)) })
    if (ok) break
    if (i > 40) throw new Error('Порт 39556 зайнятий')
    await new Promise((r) => setTimeout(r, 250))
  }
  try {
    const friend = await quickUser()
    await friend.call('PUT', '/api/bros/me', { name: 'Друг' })
    const page = await (await browser.newContext()).newPage()
    await page.goto(`/app/bros#add=${(await friend.call('GET', '/api/bros')).me.code}`)
    await page.screenshot({ path: `test-results/shots/${test.info().project.name}-login.png` })
    await page.getByRole('link', { name: 'Увійти через Google' }).click()
    await expect(page.getByRole('dialog', { name: 'Додати Друг в братву?' })).toBeVisible()
    await page.getByRole('button', { name: 'Закрити' }).click()
    await expect(page.getByRole('button', { name: 'Змінити ім’я' })).toHaveText('Гуглик')
    page.on('dialog', (d) => void d.accept())
    await page.getByRole('link', { name: 'Ще' }).click()
    await page.getByText('Керувати акаунтом').click()
    await page.getByRole('button', { name: 'Видалити акаунт' }).click()
    await page.getByLabel('Email для підтвердження').fill(email)
    await page.getByRole('dialog').getByRole('button', { name: 'Видалити акаунт' }).click()
    await expect(page.getByRole('link', { name: 'Увійти через Google' })).toBeVisible()
  } finally { google.close(); google.closeAllConnections() }
})

test('service worker показує сповіщення, а заявку у відкритому додатку лишає вікну', async ({ browser }, info) => {
  test.skip(info.project.name !== 'android', 'Доставку пуша можна зімітувати лише в Chrome')
  const [{ page, user, context }, { user: other }] = await Promise.all([phone(browser, 'Міша'), phone(browser, 'Петро')])
  await bro(user, other)
  await context.grantPermissions(['notifications', 'geolocation'])
  await page.goto('/app/bros')
  await page.evaluate(() => navigator.serviceWorker.ready)
  await page.reload()
  const cdp = await context.newCDPSession(page)
  const id = new Promise<string>((r) => cdp.on('ServiceWorker.workerRegistrationUpdated', (e) => { if (e.registrations[0]) r(e.registrations[0].registrationId) }))
  await cdp.send('ServiceWorker.enable')
  const deliver = async (m: object) => cdp.send('ServiceWorker.deliverPushMessage', { origin: process.env.E2E_URL!, registrationId: await id, data: JSON.stringify(m) })
  const shown = () => page.evaluate(async () => (await (await navigator.serviceWorker.ready).getNotifications()).map((n) => n.title))
  await deliver({ kind: 'gym', title: 'Петро у залі', body: 'Тренування почалося', url: '/bros', tag: 'gym:1', from: other.id })
  await expect.poll(shown).toEqual(['Петро у залі'])
  const refreshed = page.waitForResponse((r) => r.url().endsWith('/api/bros'))
  await deliver({ kind: 'request', title: 'Х хоче в братву', body: '', url: '/bros', tag: 'request:1', from: other.id })
  await refreshed
  expect(await shown(), 'заявка не дублюється сповіщенням').toEqual(['Петро у залі'])
})
