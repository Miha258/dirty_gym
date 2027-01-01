import './index.css'
import { BASE } from './base.ts'
import { installed } from './ui/install-state.ts'
import { startLook } from './ui/look.ts'

/** «/» — лендінг із встановленням, «/app» — сам додаток. Вантажимо лише потрібне. */
startLook()
const { pathname, search, hash } = location
const root = document.getElementById('root')!
if (pathname === BASE || pathname.startsWith(`${BASE}/`)) void import('./app.tsx').then((m) => m.start(root))
else if (pathname === '/' && !installed()) void import('./landing.tsx').then((m) => m.start(root))
// Встановлений додаток і посилання, видані до появи /app
else location.replace(BASE + (pathname === '/' ? '' : pathname) + search + hash)
