import type { HeaderMatch, ManagerKey, OneCKey } from './columns'
import type { CellValue, Currency, Grid, IsoDate } from './types'
import { currency, date, num, orderKey, text, yes } from './values'

export type Plan = { kind: 'date'; date: IsoDate } | { kind: 'text'; text: string } | { kind: 'empty' }

/** Строка заказа из файла менеджера. */
export interface ManagerRow {
  row: number
  manager: string
  number: string
  key: string
  customer: string
  currencyRaw: string
  currency: Currency | null
  invoice: number | null
  paid: number | null
  shipDate: IsoDate | null
  pay1C: IsoDate | null
  plan: Plan
  comment: string
}

/** Строка заказа из выгрузки 1С. */
export interface OneCRow {
  row: number
  number: string
  key: string
  client: string
  placed: boolean
  reserve: boolean
  samples: boolean
  currencyRaw: string
  payPct: number | null
  shipPct: number | null
  sum: number | null
  debt: number | null
  shipDate: IsoDate | null
  grey: boolean
}

const at = <K extends string>(cells: CellValue[], m: HeaderMatch<K>, key: K): CellValue => {
  const i = m.index[key]
  return i === undefined ? null : (cells[i] ?? null)
}

/** Итоговые строки ИТОГО/ВСЕГО и пустые разделители — не заказы. */
const isTotal = (cells: CellValue[]) => cells.slice(0, 4).some((c) => /^(итого|всего)/i.test(text(c)))

/** Колонка комментария менеджера: следующая после «Дата оплаты (план)», если она не занята другой колонкой. */
export function commentIndex(m: HeaderMatch<ManagerKey>): number | null {
  const plan = m.index.plan
  if (plan === undefined) return null
  const next = plan + 1
  return Object.values(m.index).includes(next) ? null : next
}

function plan(v: CellValue): Plan {
  const d = date(v)
  if (d) return { kind: 'date', date: d }
  const t = text(v)
  return t ? { kind: 'text', text: t } : { kind: 'empty' }
}

export function managerRows(grid: Grid, m: HeaderMatch<ManagerKey>): ManagerRow[] {
  const ci = commentIndex(m)
  return grid.rows
    .filter((r) => text(at(r.cells, m, 'number')) !== '' && !isTotal(r.cells))
    .map((r) => {
      const get = (k: ManagerKey) => at(r.cells, m, k)
      return {
        row: r.row,
        manager: text(get('manager')),
        number: text(get('number')),
        key: orderKey(get('number')),
        customer: text(get('customer')),
        currencyRaw: text(get('currency')),
        currency: currency(get('currency')),
        invoice: num(get('invoice')),
        paid: num(get('paid')),
        shipDate: date(get('shipDate')),
        pay1C: date(get('pay1C')),
        plan: plan(get('plan')),
        comment: ci === null ? '' : text(r.cells[ci] ?? null),
      }
    })
}

/** Цвет шрифта близок к заданному: каждый канал RGB отличается не больше чем на 24. */
export function isGreyFont(argb: string | null, grey: string): boolean {
  if (!argb) return false
  const rgb = (s: string) => {
    const h = s.replace('#', '').slice(-6)
    return [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16))
  }
  const a = rgb(argb)
  const b = rgb(grey)
  return a.every((x, i) => Number.isFinite(x) && Math.abs(x - b[i]!) <= 24)
}

export function oneCRows(grid: Grid, m: HeaderMatch<OneCKey>, greyFont: string): OneCRow[] {
  return grid.rows
    .filter((r) => r.cells.some((c) => text(c) !== '') && !isTotal(r.cells))
    .map((r) => {
      const get = (k: OneCKey) => at(r.cells, m, k)
      return {
        row: r.row,
        number: text(get('number')),
        key: orderKey(get('number')),
        client: text(get('client')),
        placed: yes(get('placed')),
        reserve: yes(get('reserve')),
        samples: yes(get('samples')),
        currencyRaw: text(get('currency')),
        payPct: num(get('payPct')),
        shipPct: num(get('shipPct')),
        sum: num(get('sum')),
        debt: num(get('debt')),
        shipDate: date(get('shipDate')),
        grey: isGreyFont(r.fontArgb, greyFont),
      }
    })
}
