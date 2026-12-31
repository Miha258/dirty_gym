import { BadRequestException } from '@nestjs/common'

export const bad = (message: string): never => { throw new BadRequestException(message) }

export function object(v: unknown): Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v) ? (v as Record<string, unknown>) : bad('Очікується об’єкт JSON')
}
export function email(v: unknown): string {
  const s = typeof v === 'string' ? v.trim().toLowerCase() : ''
  return s.length <= 254 && /^[^\s@<>"',;]+@[^\s@<>"',;]+\.[^\s@<>"',;]+$/.test(s) ? s : bad('Некоректний email')
}
/** Верхня межа, щоб довжелезний пароль не став атакою на процесор */
export function newPassword(v: unknown): string {
  return typeof v === 'string' && v.length >= 8 && v.length <= 200 ? v : bad('Пароль має містити від 8 до 200 символів')
}
export function text(v: unknown, name: string, max: number): string {
  return typeof v === 'string' && v.length > 0 && v.length <= max ? v : bad(`Некоректне поле ${name}`)
}
export const isUuid = (v: unknown): v is string => typeof v === 'string' && /^[\da-f]{8}(-[\da-f]{4}){3}-[\da-f]{12}$/i.test(v)
/** Ім'я для братви: будь-яка мова, без керівних символів */
export function personName(v: unknown): string {
  const s = typeof v === 'string' ? v.trim().normalize('NFC').replace(/\s+/g, ' ') : ''
  return s.length >= 2 && s.length <= 30 && /[\p{L}\d]/u.test(s) && !/[\p{C}<>]/u.test(s) ? s : bad('Ім’я: від 2 до 30 символів')
}
export function number(v: unknown, name: string, min: number, max: number): number {
  return typeof v === 'number' && v >= min && v <= max ? v : bad(`Некоректне поле ${name}`)
}
export function nickname(v: unknown): string {
  const s = typeof v === 'string' ? v.trim().normalize('NFC') : ''
  return /^[\p{L}\d][\p{L}\d _-]{1,18}[\p{L}\d]$/u.test(s) ? s : bad('Псевдонім: від 3 до 20 літер, цифр, пробілів, _ або -')
}
