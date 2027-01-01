import { by } from './look.ts'

/** false, якщо людина ввімкнула на телефоні «Зменшення руху» */
export const lively = () => !matchMedia('(prefers-reduced-motion: reduce)').matches

const COLORS = by(['#ffffff', '#3f86ff', '#7fb2ff', '#2563eb', '#fbbf4a'], ['#ff4f9f', '#ff8fc2', '#db1f77', '#c86bff', '#ffc94d'])
/** Залп конфеті. Дотиків не перехоплює, прибирає за собою сам. */
export function confetti() {
  if (!lively()) return
  const layer = document.createElement('div')
  layer.setAttribute('aria-hidden', 'true')
  layer.style.cssText = 'position:fixed;inset:0;z-index:60;overflow:hidden;pointer-events:none'
  document.body.append(layer)
  const all = Array.from({ length: 44 }, () => {
    const bit = document.createElement('i')
    const size = 6 + Math.random() * 7
    bit.style.cssText = `position:absolute;left:50%;top:38%;width:${size}px;height:${size * (Math.random() < 0.5 ? 1 : 0.45)}px;border-radius:2px;background:${COLORS[Math.floor(Math.random() * COLORS.length)]}`
    // Жіноча версія сипле ще й сердечками
    if (by(false, Math.random() < 0.5)) { bit.style.color = bit.style.background; bit.style.background = 'none'; bit.style.font = `normal ${size * 2.4}px/1 system-ui`; bit.textContent = '♥\ufe0e' }
    layer.append(bit)
    const angle = Math.random() * Math.PI * 2
    const far = 70 + Math.random() * 170
    const [x, y, turn] = [Math.cos(angle) * far, Math.sin(angle) * far - 90, Math.random() * 900 - 450]
    return bit.animate([
      { transform: 'translate(0,0) scale(0.3)', opacity: 1 },
      { transform: `translate(${x}px,${y}px) rotate(${turn / 2}deg)`, opacity: 1, offset: 0.35, easing: 'cubic-bezier(0.4,0,1,1)' },
      { transform: `translate(${x * 1.25}px,${y + innerHeight * 0.55}px) rotate(${turn}deg)`, opacity: 0 },
    ], { duration: 1300 + Math.random() * 700, easing: 'cubic-bezier(0.1,0.8,0.3,1)', fill: 'both' }).finished
  })
  void Promise.allSettled(all).then(() => layer.remove())
}
