import type { ManagerRow, Plan } from './rows'
import type { Currency, IsoDate, Manager } from './types'
import { CURRENCY_LABEL, FOREIGN, managerFullName } from './types'

/** Где что стоит на первом листе отчёта. Буквы колонок. */
export interface Layout {
  sheetTitle: string
  totalLabel: string
  manager: string
  number: string
  customer: string
  currency: string
  invoice: string
  paid: string
  debt: string
  rub: string
  ship: string
  pay1C: string | null
  plan: string
  comment: string
  rate: Record<Exclude<Currency, 'RUB'>, string>
  rateLabel: string
  headers: Record<string, string>
}

/** ОБЩАЯ, лист «Дебиторка» (docs/SPEC.md, 8.1). */
export const GENERAL: Layout = {
  sheetTitle: 'Дебиторка',
  totalLabel: 'ИТОГО:',
  manager: 'A',
  number: 'B',
  customer: 'C',
  currency: 'D',
  invoice: 'E',
  paid: 'F',
  debt: 'G',
  rub: 'H',
  ship: 'I',
  pay1C: null,
  plan: 'J',
  comment: 'K',
  rate: { USD: 'K', EUR: 'L', CNY: 'M' },
  rateLabel: 'N',
  headers: {
    A: 'Менеджер',
    B: '№ заказа',
    C: 'Заказчик',
    D: 'Валюта',
    E: 'Сумма счета',
    F: 'Сумма оплаты',
    G: 'ДЗ по счету',
    H: 'В руб. (USD/EUR)',
    I: 'Дата полной отгрузки (т/н)',
    J: 'Дата оплаты (план)',
  },
}

/** ДЗ, лист «Дебиторка 100% отгрузка» (docs/SPEC.md, 8.2). Курс CNY добавлен в N1. */
export const DEBT: Layout = {
  sheetTitle: 'Дебиторка 100% отгрузка',
  totalLabel: 'ИТОГО',
  manager: 'A',
  number: 'B',
  customer: 'C',
  currency: 'D',
  invoice: 'E',
  paid: 'F',
  debt: 'G',
  rub: 'H',
  ship: 'I',
  pay1C: 'J',
  plan: 'K',
  comment: 'L',
  rate: { USD: 'L', EUR: 'M', CNY: 'N' },
  rateLabel: 'O',
  headers: {
    A: 'Менеджер',
    B: '№ заказа',
    C: 'Заказчик',
    D: 'Валюта',
    E: 'Сумма счета',
    F: 'Сумма оплаты',
    G: 'ДЗ по счету',
    H: 'В руб. (USD/EUR)',
    I: 'Дата последней реализации (т/н)',
    J: 'Дата оплаты (1С)',
    K: 'Дата оплаты (план)',
  },
}

export type Cell = string | number | { formula: string } | { date: IsoDate } | null

export type RowKind = 'data' | 'total' | 'totalRub' | 'separator' | 'grand' | 'grandRub' | 'blank' | 'subtotal'

export interface PlannedRow {
  kind: RowKind
  cells: Record<string, Cell>
  currency?: Currency
  /** Подсветить ячейку «Дата оплаты (план)»: даты нет или в ней текст. */
  planWarn?: boolean
  /** Подсветить «Дата оплаты (1С)»: менеджер с ручной проверкой. */
  manualPay1C?: boolean
  /** Подсветить «Дата оплаты (1С)»: даты нет, клиент уточняет у менеджера. */
  pay1CWarn?: boolean
}

/** Строка отчёта: заказ исправленной копии с известной валютой. */
export type ReportRow = ManagerRow & { currency: Currency }

/** Блок менеджера в отчёте: его заказы подряд, под ними ИТОГО. */
export interface Block {
  manager: Manager
  rows: ReportRow[]
}

const abs = (col: string) => `$${col}$1`
const f = (formula: string) => ({ formula })

/** «E5:E6,E8» — строки одной валюты, соседние строки сливаются в диапазон. */
export function ranges(col: string, rows: number[]): string {
  const parts: string[] = []
  let start = rows[0]!
  let prev = start
  for (const r of [...rows.slice(1), Number.NaN]) {
    if (r === prev + 1) {
      prev = r
      continue
    }
    parts.push(start === prev ? `${col}${start}` : `${col}${start}:${col}${prev}`)
    start = r
    prev = r
  }
  return parts.join(',')
}

const planCell = (p: Plan): Cell => (p.kind === 'date' ? { date: p.date } : p.kind === 'text' ? p.text : null)

/** Порядок строк ИТОГО в блоке — как в образце: сначала валютные, потом рубли. */
const TOTAL_ORDER: Currency[] = ['USD', 'EUR', 'CNY', 'RUB']
const GRAND: { currency: Currency; label: string }[] = [
  { currency: 'CNY', label: 'Счета в юанях' },
  { currency: 'EUR', label: 'Счета в евро' },
  { currency: 'USD', label: 'Долларовые счета' },
  { currency: 'RUB', label: 'Рублевые счета' },
]

/**
 * Раскладка первого листа: блоки менеджеров, ИТОГО по валютам, разделители, ВСЕГО и SUBTOTAL.
 * Все суммы — формулы, как в образцах: Excel пересчитывает их при правке файла.
 */
export function planSheet(blocks: Block[], L: Layout): PlannedRow[] {
  const out: PlannedRow[] = []
  let r = 2
  const totals: Record<Currency, number[]> = { RUB: [], USD: [], EUR: [], CNY: [] }
  const rate = (c: Exclude<Currency, 'RUB'>) => abs(L.rate[c])

  for (const block of blocks) {
    const managerName = managerFullName(block.manager)
    const byCurrency: Record<Currency, number[]> = { RUB: [], USD: [], EUR: [], CNY: [] }
    for (const row of block.rows) {
      const c = row.currency
      byCurrency[c].push(r)
      const cells: Record<string, Cell> = {
        [L.manager]: managerName,
        [L.number]: row.number,
        [L.customer]: row.customer,
        [L.currency]: CURRENCY_LABEL[c],
        [L.invoice]: row.invoice,
        [L.paid]: row.paid,
        [L.debt]: f(`${L.invoice}${r}-${L.paid}${r}`),
        [L.rub]: c === 'RUB' ? null : f(`${L.debt}${r}*${rate(c)}`),
        [L.ship]: row.shipDate ? { date: row.shipDate } : null,
        [L.plan]: planCell(row.plan),
        [L.comment]: row.comment || null,
      }
      if (L.pay1C) cells[L.pay1C] = row.pay1C ? { date: row.pay1C } : null
      out.push({
        kind: 'data',
        cells,
        currency: c,
        planWarn: row.plan.kind !== 'date',
        manualPay1C: block.manager.manualPay1C && L.pay1C !== null,
        pay1CWarn: L.pay1C !== null && row.pay1C === null,
      })
      r++
    }

    const blockTotals: Partial<Record<Currency, number>> = {}
    for (const c of TOTAL_ORDER) {
      if (byCurrency[c].length === 0) continue
      blockTotals[c] = r
      totals[c].push(r)
      out.push({
        kind: 'total',
        currency: c,
        cells: {
          [L.manager]: managerName,
          [L.number]: L.totalLabel,
          [L.currency]: CURRENCY_LABEL[c],
          [L.invoice]: f(`SUM(${ranges(L.invoice, byCurrency[c])})`),
          [L.paid]: f(`SUM(${ranges(L.paid, byCurrency[c])})`),
          [L.debt]: f(`${L.invoice}${r}-${L.paid}${r}`),
          [L.rub]: c === 'RUB' ? null : f(`${L.debt}${r}*${rate(c)}`),
        },
      })
      r++
    }

    if (FOREIGN.some((c) => blockTotals[c] !== undefined)) {
      const sum = (col: string) =>
        (['RUB', ...FOREIGN] as Currency[])
          .filter((c) => blockTotals[c] !== undefined)
          .map((c) => (c === 'RUB' ? `${col}${blockTotals[c]}` : `${col}${blockTotals[c]}*${rate(c)}`))
          .join('+')
      out.push({
        kind: 'totalRub',
        currency: 'RUB',
        cells: {
          [L.manager]: managerName,
          [L.number]: L.totalLabel,
          [L.currency]: CURRENCY_LABEL.RUB,
          [L.invoice]: f(sum(L.invoice)),
          [L.paid]: f(sum(L.paid)),
          [L.debt]: f(`${L.invoice}${r}-${L.paid}${r}`),
        },
      })
      r++
    }

    out.push({ kind: 'separator', cells: {} })
    r++
  }

  const grandRow: Partial<Record<Currency, number>> = {}
  for (const g of GRAND) {
    grandRow[g.currency] = r
    const list = totals[g.currency]
    const sum = (col: string) => (list.length ? `SUM(${list.map((t) => `${col}${t}`).join(',')})` : '0')
    out.push({
      kind: 'grand',
      currency: g.currency,
      cells: {
        [L.number]: 'ВСЕГО:',
        [L.customer]: g.label,
        [L.currency]: CURRENCY_LABEL[g.currency],
        [L.invoice]: f(sum(L.invoice)),
        [L.paid]: f(sum(L.paid)),
        [L.debt]: f(`${L.invoice}${r}-${L.paid}${r}`),
        [L.rub]: g.currency === 'RUB' ? null : f(`${L.debt}${r}*${rate(g.currency)}`),
      },
    })
    r++
  }
  const rubSum = (col: string) => `${col}${grandRow.RUB}+${FOREIGN.map((c) => `${col}${grandRow[c]}*${rate(c)}`).join('+')}`
  out.push({
    kind: 'grandRub',
    cells: {
      [L.number]: 'ВСЕГО:',
      [L.customer]: 'сумма руб.',
      [L.currency]: CURRENCY_LABEL.RUB,
      [L.invoice]: f(rubSum(L.invoice)),
      [L.paid]: f(rubSum(L.paid)),
      [L.debt]: f(`${L.invoice}${r}-${L.paid}${r}`),
    },
  })
  const lastGrand = r
  r++
  out.push({ kind: 'blank', cells: {} })
  r++
  const sub = (col: string) => f(`SUBTOTAL(9,${col}2:${col}${lastGrand})`)
  out.push({ kind: 'subtotal', cells: { [L.invoice]: sub(L.invoice), [L.paid]: sub(L.paid), [L.debt]: sub(L.debt), [L.rub]: sub(L.rub) } })
  return out
}

/** Лист «ЗАКАЗЧИКИ ИТОГО ДЗ»: колонки. По менеджеру и заказчику сверка связывает строки, суммы сверяет как числа. */
export const CUSTOMERS = { manager: 'A', customer: 'B', paid: 'C', debt: 'D' }

/** Лист «ЗАКАЗЧИКИ ИТОГО ДЗ»: менеджер + уникальный заказчик, суммы — SUMIFS по первому листу. */
export function planCustomers(blocks: Block[], L: Layout, sheet: PlannedRow[]): PlannedRow[] {
  const last = sheet.length + 1
  const ref = (col: string) => `'${L.sheetTitle}'!$${col}$2:$${col}$${last}`
  const rateRef = (c: Exclude<Currency, 'RUB'>) => `'${L.sheetTitle}'!$${L.rate[c]}$1`
  const out: PlannedRow[] = []
  const seen = new Set<string>()
  for (const b of blocks) {
    const managerName = managerFullName(b.manager)
    for (const row of b.rows) {
      const k = `${managerName}\u0000${row.customer}`
      if (!row.customer || seen.has(k)) continue
      seen.add(k)
      const r = out.length + 2
      const ifs = (col: string, cur: string) => `SUMIFS(${ref(col)},${ref(L.manager)},${CUSTOMERS.manager}${r},${ref(L.customer)},${CUSTOMERS.customer}${r},${ref(L.currency)},"${cur}")`
      const paid = [ifs(L.paid, CURRENCY_LABEL.RUB), ...FOREIGN.map((c) => `${ifs(L.paid, CURRENCY_LABEL[c])}*${rateRef(c)}`)].join('+')
      const debt = [ifs(L.debt, CURRENCY_LABEL.RUB), ...FOREIGN.map((c) => ifs(L.rub, CURRENCY_LABEL[c]))].join('+')
      out.push({ kind: 'data', cells: { [CUSTOMERS.manager]: managerName, [CUSTOMERS.customer]: row.customer, [CUSTOMERS.paid]: f(paid), [CUSTOMERS.debt]: f(debt) } })
    }
  }
  const end = out.length + 1
  const sub = (col: string) => f(`SUBTOTAL(9,${col}2:${col}${end})`)
  out.push({ kind: 'subtotal', cells: { [CUSTOMERS.paid]: sub(CUSTOMERS.paid), [CUSTOMERS.debt]: sub(CUSTOMERS.debt) } })
  return out
}
