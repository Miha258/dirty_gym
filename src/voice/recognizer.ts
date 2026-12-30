/** Обгортка над Web Speech API, яка не довіряє йому: на iPhone у встановленому PWA він може мовчки зависнути. */

export type VoiceFailure = 'unsupported' | 'blocked' | 'denied' | 'offline' | 'silence' | 'stalled'

export interface RecognizerCallbacks {
  onListening: () => void
  onInterim: (text: string) => void
  onResult: (alternatives: string[]) => void
  onFailure: (why: VoiceFailure) => void
}

interface SpeechAlternatives extends ArrayLike<{ transcript: string }> { isFinal: boolean }
interface SpeechRecognitionLike {
  lang: string
  interimResults: boolean
  maxAlternatives: number
  continuous: boolean
  start(): void
  abort(): void
  stop(): void
  onstart: (() => void) | null
  onsoundstart: (() => void) | null
  onspeechstart: (() => void) | null
  onresult: ((e: { results: ArrayLike<SpeechAlternatives> }) => void) | null
  onerror: ((e: { error: string }) => void) | null
  onend: (() => void) | null
}
type Ctor = new () => SpeechRecognitionLike

export const WATCHDOG_MS = 5000

const FALLBACK_KEY = 'voice-fallback'
const STALLS_KEY = 'voice-stalls'
export const isFallbackRemembered = () => localStorage.getItem(FALLBACK_KEY) === '1'
export function resetFallback() {
  localStorage.removeItem(FALLBACK_KEY)
  localStorage.removeItem(STALLS_KEY)
}

/** Одне зависання може бути просто тишею, тому голос вимикаємо лише після двох поспіль. */
function remember(why: VoiceFailure) {
  if (why === 'unsupported' || why === 'blocked') localStorage.setItem(FALLBACK_KEY, '1')
  if (why === 'stalled') {
    const n = Number(localStorage.getItem(STALLS_KEY) ?? 0) + 1
    localStorage.setItem(STALLS_KEY, String(n))
    if (n >= 2) localStorage.setItem(FALLBACK_KEY, '1')
  }
}

/** stop() скасовує слухання без результату */
export function listen(cb: RecognizerCallbacks): { stop: () => void } {
  const w = window as unknown as { SpeechRecognition?: Ctor; webkitSpeechRecognition?: Ctor }
  const Recognition = w.SpeechRecognition ?? w.webkitSpeechRecognition
  let done = false
  let timer: ReturnType<typeof setTimeout> | undefined
  let rec: SpeechRecognitionLike | null = null

  const finish = (after?: () => void) => {
    if (done) return
    done = true
    clearTimeout(timer)
    try { rec?.abort() } catch { /* вже зупинено */ }
    after?.()
  }
  const fail = (why: VoiceFailure) => finish(() => { remember(why); cb.onFailure(why) })
  const alive = () => {
    clearTimeout(timer)
    if (!done) timer = setTimeout(() => fail('stalled'), WATCHDOG_MS)
  }

  if (!Recognition) {
    queueMicrotask(() => fail('unsupported'))
    return { stop: () => finish() }
  }

  rec = new Recognition()
  rec.lang = 'uk-UA'
  rec.interimResults = true
  rec.maxAlternatives = 5
  rec.continuous = false
  let heard: string[] = []
  rec.onstart = () => { if (!done) { alive(); cb.onListening() } }
  rec.onsoundstart = alive
  rec.onspeechstart = alive
  rec.onresult = (e) => {
    if (done) return
    alive()
    const result = e.results[e.results.length - 1]
    heard = Array.from(result, (a) => a.transcript)
    if (result.isFinal) finish(() => { resetFallback(); cb.onResult(heard) })
    else cb.onInterim(heard[0] ?? '')
  }
  rec.onerror = (e) => {
    const map: Record<string, VoiceFailure> = { 'service-not-allowed': 'blocked', 'language-not-supported': 'blocked', 'not-allowed': 'denied', 'audio-capture': 'denied', network: 'offline', 'no-speech': 'silence' }
    fail(map[e.error] ?? 'stalled')
  }
  // Safari інколи завершує сесію без фінального результату: беремо те, що вже почули
  rec.onend = () => (heard.length ? finish(() => { resetFallback(); cb.onResult(heard) }) : fail('silence'))
  alive()
  try { rec.start() } catch { fail('stalled') }
  return { stop: () => finish() }
}
