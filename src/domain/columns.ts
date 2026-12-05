import type { Mapping } from './types'
import { headerKey, similarity } from './values'

export interface ColumnDef<K extends string> {
  key: K
  /** Эталонное название: его приложение пишет в шапку. */
  title: string
  /** Другие названия той же колонки (синонимы). */
  aliases: string[]
  required: boolean
}

export type ManagerKey = 'manager' | 'number' | 'customer' | 'currency' | 'invoice' | 'paid' | 'debt' | 'rub' | 'shipDate' | 'pay1C' | 'plan'

/** Эталон файла менеджера (docs/SPEC.md, раздел 5.2). */
export const MANAGER_COLUMNS: ColumnDef<ManagerKey>[] = [
  { key: 'manager', title: 'Менеджер', aliases: [], required: false },
  { key: 'number', title: '№ заказа', aliases: ['Номер заказа', 'Номер', 'Заказ'], required: true },
  { key: 'customer', title: 'Заказчик', aliases: ['Клиент', 'Контрагент'], required: true },
  { key: 'currency', title: 'Валюта', aliases: [], required: true },
  { key: 'invoice', title: 'Сумма счета', aliases: ['Сумма'], required: true },
  { key: 'paid', title: 'Сумма оплаты', aliases: ['Оплачено'], required: true },
  { key: 'debt', title: 'ДЗ по счету', aliases: ['Долг клиента', 'Долг'], required: false },
  { key: 'rub', title: 'В руб. (USD/EUR)', aliases: ['В руб.', 'В рублях'], required: false },
  {
    key: 'shipDate',
    title: 'Дата последней реализации',
    aliases: ['Дата последней реализации (т/н)', 'Дата полной отгрузки (т/н)', 'Дата полной отгрузки', 'Дата отгрузки, факт'],
    required: true,
  },
  { key: 'pay1C', title: 'Дата платежа (1С)', aliases: ['Дата оплаты (1С)'], required: false },
  { key: 'plan', title: 'Дата оплаты (план)', aliases: ['График оплаты план', 'График оплаты'], required: true },
]

export type OneCKey = 'placed' | 'client' | 'number' | 'reserve' | 'samples' | 'currency' | 'payPct' | 'shipPct' | 'sum' | 'debt' | 'shipDate'

/** Эталон выгрузки 1С. «Резевный счет» — так колонка названа в 1С (с опечаткой). */
export const ONEC_COLUMNS: ColumnDef<OneCKey>[] = [
  { key: 'placed', title: 'Размещен к закупке', aliases: [], required: true },
  { key: 'client', title: 'Клиент', aliases: ['Заказчик', 'Контрагент'], required: true },
  { key: 'number', title: 'Номер', aliases: ['№ заказа', 'Номер заказа'], required: true },
  { key: 'reserve', title: 'Резевный счет', aliases: ['Резервный счет', 'Резерв'], required: true },
  { key: 'samples', title: 'ИНК образцы', aliases: ['Образцы'], required: true },
  { key: 'currency', title: 'Валюта', aliases: [], required: false },
  { key: 'payPct', title: '% оплаты', aliases: ['Процент оплаты'], required: true },
  { key: 'shipPct', title: '% отгрузки', aliases: ['Процент отгрузки'], required: true },
  { key: 'sum', title: 'Сумма', aliases: ['Сумма счета'], required: true },
  { key: 'debt', title: 'Долг клиента', aliases: ['Долг', 'ДЗ по счету'], required: true },
  { key: 'shipDate', title: 'Дата отгрузки, факт', aliases: ['Дата отгрузки', 'Дата последней реализации'], required: true },
]

/** Неизвестный заголовок, похожий на эталонный: показывается клиенту на одобрение. */
export interface ColumnProposal<K extends string = string> {
  key: K
  index: number
  from: string
  to: string
}

export interface HeaderMatch<K extends string> {
  /** Номер колонки (с 0) для каждого найденного ключа. */
  index: Partial<Record<K, number>>
  proposals: ColumnProposal<K>[]
  /** Пары, применённые из памяти без вопроса. */
  remembered: ColumnProposal<K>[]
  /** Обязательные колонки, которых нет и для которых нечего предложить. */
  missing: ColumnDef<K>[]
}

const FUZZY_MIN = 0.6

const exactKeys = <K extends string>(def: ColumnDef<K>) => [def.title, ...def.aliases].map(headerKey)

/** Ищет колонки по названию: точное совпадение, затем память, затем похожее название. */
export function matchHeaders<K extends string>(headers: string[], defs: ColumnDef<K>[], memory: Mapping[]): HeaderMatch<K> {
  const index: Partial<Record<K, number>> = {}
  const used = new Set<number>()
  const keys = headers.map(headerKey)

  for (const def of defs) {
    const names = exactKeys(def)
    const i = keys.findIndex((k, j) => !used.has(j) && k !== '' && names.includes(k))
    if (i >= 0) {
      index[def.key] = i
      used.add(i)
    }
  }

  const remembered: ColumnProposal<K>[] = []
  for (const def of defs) {
    if (index[def.key] !== undefined) continue
    const i = headers.findIndex(
      (h, j) => !used.has(j) && memory.some((m) => m.kind === 'column' && headerKey(m.from) === keys[j] && m.to === def.title && h !== ''),
    )
    if (i >= 0) {
      index[def.key] = i
      used.add(i)
      remembered.push({ key: def.key, index: i, from: headers[i]!, to: def.title })
    }
  }

  const proposals: ColumnProposal<K>[] = []
  const missing: ColumnDef<K>[] = []
  for (const def of defs) {
    if (index[def.key] !== undefined) continue
    const names = exactKeys(def)
    let best = -1
    let bestScore = FUZZY_MIN
    keys.forEach((k, j) => {
      if (used.has(j) || k === '') return
      const score = Math.max(...names.map((n) => similarity(n, k)))
      if (score >= bestScore) {
        best = j
        bestScore = score
      }
    })
    if (best >= 0) {
      index[def.key] = best
      used.add(best)
      proposals.push({ key: def.key, index: best, from: headers[best]!, to: def.title })
    } else if (def.required) {
      missing.push(def)
    }
  }
  return { index, proposals, remembered, missing }
}

/** Строка шапки: среди первых строк листа та, где больше всего точных названий колонок. */
export function findHeaderRow<K extends string>(firstRows: string[][], defs: ColumnDef<K>[]): number {
  const all = new Set(defs.flatMap(exactKeys))
  let best = 0
  let bestCount = -1
  firstRows.forEach((cells, i) => {
    const count = cells.filter((c) => all.has(headerKey(c))).length
    if (count > bestCount) {
      best = i
      bestCount = count
    }
  })
  return best
}
