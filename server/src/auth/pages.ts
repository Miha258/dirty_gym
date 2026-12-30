/**
 * Сторінки з листів сервер віддає сам, без PWA: посилання відкриється в браузері, де додаток може бути не встановлено.
 * Дія лише за кнопкою (POST): поштові сканери відкривають посилання і могли б «з'їсти» одноразовий токен.
 */
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`)
export const PAGE_CSP = "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'"

function page(title: string, body: string) {
  return `<!doctype html><html lang="uk"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(title)}</title>
<style>:root{color-scheme:dark}body{margin:0;min-height:100vh;display:grid;place-items:center;background:#071229;color:#f5f9ff;font:17px/1.5 system-ui,sans-serif}main{width:min(100% - 40px,400px)}h1{font-size:26px;line-height:1.2;margin:0 0 8px}p{color:#a3b8dc;margin:0 0 20px}label{display:block;margin-bottom:16px}input{box-sizing:border-box;width:100%;min-height:52px;margin-top:6px;padding:0 14px;border:0;border-radius:12px;background:#1b3059;color:inherit;font:inherit}button{width:100%;min-height:56px;border:0;border-radius:12px;background:#2563eb;color:#fff;font:600 18px system-ui,sans-serif}:focus-visible{outline:2px solid #7fb2ff;outline-offset:2px}</style></head><body><main><h1>${esc(title)}</h1>${body}</main></body></html>`
}
const form = (action: string, token: string, inner: string) => `<form method="post" action="${action}"><input type="hidden" name="token" value="${esc(token)}">${inner}</form>`

export const verifyPage = (token: string) => page('Підтвердь email', form('/api/auth/verify', token, '<button>Підтвердити email</button>'))
export const resetPage = (token: string, error = '') =>
  page('Новий пароль', `<p>${esc(error || 'На всіх пристроях доведеться увійти знову.')}</p>` + form('/api/auth/password/reset', token, '<label>Пароль, щонайменше 8 символів<input type="password" name="password" minlength="8" maxlength="200" autocomplete="new-password" required></label><button>Змінити пароль</button>'))
export const messagePage = (title: string, text: string) => page(title, `<p>${esc(text)}</p>`)
