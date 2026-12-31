/**
 * Помилка iOS (https://bugs.webkit.org/show_bug.cgi?id=313800): якщо іконку додано зі стилем black-translucent,
 * сторінка починається під годинником, але на коротких екранах вона нижча за дисплей рівно на його висоту:
 * нижня панель висить над порожньою смугою. Щойно сторінка довша за дисплей, iOS віддає їй увесь екран.
 * Стиль запам'ятовується, коли додають іконку, тому прибрати його з index.html замало: старі іконки лікуємо тут.
 */
export const strip = (screenHeight: number, pageHeight: number, top: number) =>
  top > 0 && Math.abs(screenHeight - pageHeight - top) <= 2 ? screenHeight - pageHeight : 0

export function watchStrip() {
  if (!(navigator as { standalone?: boolean }).standalone) return
  const html = document.documentElement
  // Невидима рамка займає рівно ту область, до якої кріпляться нижня панель і вікна
  const frame = document.createElement('div')
  frame.style.cssText = 'position:fixed;inset:0;visibility:hidden;pointer-events:none;padding-top:env(safe-area-inset-top)'
  document.body.append(frame)
  // Не подія resize: вона приходить не щоразу, коли ця область змінюється
  new ResizeObserver(() => {
    const top = parseFloat(getComputedStyle(frame).paddingTop)
    html.style.minHeight = top ? `${screen.height + 1}px` : ''
    // Поки смуга є, смужка «Додому» лежить у ній, і відступ під неї лише підняв би панель ще вище
    html.style.setProperty('--strip', `${strip(screen.height, frame.offsetHeight, top)}px`)
  }).observe(frame)
}
