import type { CellValue, Currency, IsoDate } from './types'

/** Текст ячейки без пробелов по краям; пустая ячейка — пустая строка. */
export function text(v: CellValue): string {
  if (v === null) return ''
  if (v instanceof Date) return formatDate(toIso(v))
  return String(v).trim()
}

/** Число из ячейки: «1 692 336,11», «100%», 100. Не число — null. */
export function num(v: CellValue): number | null {
  if (typeof v === 'number') return Number.isFinite(v) ? v : null
  if (typeof v !== 'string') return null
  const s = v.replace(/[\s %]/g, '').replace(',', '.')
  if (s === '' || !/^-?\d+(\.\d+)?$/.test(s)) return null
  return Number(s)
}

export const yes = (v: CellValue) => text(v).toLowerCase() === 'да'

const toIso = (d: Date): IsoDate =>
  `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-${String(d.getUTCDate()).padStart(2, '0')}`

/** Дата из ячейки: дата Excel или текст «ДД.ММ.ГГГГ» (так даты выгружает 1С). Иначе null. */
export function date(v: CellValue): IsoDate | null {
  if (v instanceof Date) return Number.isNaN(v.getTime()) ? null : toIso(v)
  const m = /^(\d{1,2})\.(\d{1,2})\.(\d{4})$/.exec(text(v))
  if (!m) return null
  const [, d, mo, y] = m
  return `${y}-${mo!.padStart(2, '0')}-${d!.padStart(2, '0')}`
}

/** Номер колонки по букве: A → 1, AB → 28. */
export const colNum = (letter: string) => [...letter].reduce((n, ch) => n * 26 + ch.charCodeAt(0) - 64, 0)

/** Буква колонки по номеру: 1 → A, 28 → AB. */
export function colLetter(col: number): string {
  let s = ''
  for (let n = col; n > 0; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + ((n - 1) % 26)) + s
  return s
}

/** «2026-12-05» → «05.12.2026». */
export function formatDate(iso: IsoDate): string {
  const [y, m, d] = iso.split('-')
  return `${d}.${m}.${y}`
}

const MONEY = new Intl.NumberFormat('ru-RU', { minimumFractionDigits: 2, maximumFractionDigits: 2 })

/** Сумма для писем и экрана: «1 692 336,11». Пустая — «—». */
export const formatMoney = (n: number | null) => (n === null ? '—' : MONEY.format(n))

const NUMBER = new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 4 })

/** Число ячейки на экране сверки: до 4 знаков, чтобы курс «82,3692» не округлялся, как в formatMoney. */
export const formatNumber = (n: number) => NUMBER.format(n)

/** Дата для записи в Excel: полночь UTC, иначе Excel покажет соседний день. */
export function excelDate(iso: IsoDate): Date {
  const [y, m, d] = iso.split('-').map(Number)
  return new Date(Date.UTC(y!, m! - 1, d!))
}

const CURRENCY_WORDS: [RegExp, Currency][] = [
  [/^(руб|rub|rur|₽|рубль|рубли)/, 'RUB'],
  [/^(usd|\$|долл)/, 'USD'],
  [/^(eur|€|евро)/, 'EUR'],
  [/^(cny|rmb|юан|¥)/, 'CNY'],
]

/** Валюта из ячейки: «руб.», «USD», «евро». Неизвестная — null. */
export function currency(v: CellValue): Currency | null {
  const s = text(v).toLowerCase()
  return CURRENCY_WORDS.find(([re]) => re.test(s))?.[1] ?? null
}

/** Номер заказа для сравнения: без пробелов по краям, без учёта регистра. */
export const orderKey = (v: CellValue) => text(v).replace(/\s+/g, ' ').toUpperCase()

/** Заголовок колонки для сравнения: только буквы и цифры, ё → е. */
export const headerKey = (s: string) =>
  s.toLowerCase().replace(/ё/g, 'е').replace(/[^a-zа-я0-9]+/g, ' ').trim()

const ORG_FORMS = new Set(['ооо', 'оао', 'зао', 'пао', 'ао', 'нао', 'ип', 'фгуп', 'гуп', 'муп', 'фгбу', 'ано'])

/** Название фирмы без мелких отличий: регистр, кавычки, форма собственности, пробелы, ё/е. */
export function firmKey(s: string): string {
  return headerKey(s)
    .split(' ')
    .filter((w) => w && !ORG_FORMS.has(w))
    .join(' ')
}

/** Похожесть строк от 0 до 1 по парам соседних букв (коэффициент Дайса). */
export function similarity(a: string, b: string): number {
  if (a === b) return 1
  if (a.length < 2 || b.length < 2) return 0
  const pairs = (s: string) => {
    const m = new Map<string, number>()
    for (let i = 0; i < s.length - 1; i++) {
      const p = s.slice(i, i + 2)
      m.set(p, (m.get(p) ?? 0) + 1)
    }
    return m
  }
  const pa = pairs(a)
  const pb = pairs(b)
  let common = 0
  for (const [p, n] of pa) common += Math.min(n, pb.get(p) ?? 0)
  return (2 * common) / (a.length - 1 + b.length - 1)
}
