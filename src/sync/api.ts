import { sisters } from '../ui/look.ts'
import type { Remote, RemoteRow } from './engine.ts'

export class ApiError extends Error {
  readonly status: number
  constructor(status: number, message: string) {
    super(message)
    this.status = status
  }
}
/** Застосунок віддає статичний хостинг без бекенду */
export class NoServerError extends Error {}

export async function api<T>(method: 'GET' | 'POST' | 'PUT' | 'DELETE', path: string, body?: unknown): Promise<T> {
  const res = await fetch(`/api${path}`, {
    method,
    credentials: 'same-origin',
    headers: body === undefined ? undefined : { 'content-type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(20_000),
  })
  if (res.status === 204) return undefined as T
  if (!res.headers.get('content-type')?.includes('application/json')) {
    if (res.status >= 500) throw new ApiError(res.status, 'Сервер тимчасово недоступний')
    throw new NoServerError('Сервер не підключено')
  }
  const data = (await res.json()) as T & { error?: string }
  if (!res.ok) throw new ApiError(res.status, sisters(data.error ?? `Помилка ${res.status}`))
  return data
}

export const remote: Remote = {
  async upsert(table, rows) {
    await api('POST', '/sync/push', { table, rows })
  },
  async pull(table, since, limit) {
    const q = new URLSearchParams({ table, limit: String(limit) })
    if (since) q.set('since', since)
    return (await api<{ rows: RemoteRow[] }>('GET', `/sync/pull?${q}`)).rows
  },
}
