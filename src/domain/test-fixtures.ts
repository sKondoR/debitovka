import type { ManagerRow, OneCRow } from './rows'
import type { CellValue, GridRow, Manager } from './types'
import { text } from './values'

/** Заготовки для unit-тестов domain: менеджер, шапки эталонов, строки заказов и лист без Excel. */

export const MANAGER_HEADERS = ['Менеджер', '№ заказа', 'Заказчик', 'Валюта', 'Сумма счета', 'Сумма оплаты', 'ДЗ по счету', 'В руб. (USD/EUR)', 'Дата последней реализации', 'Дата платежа (1С)', 'Дата оплаты (план)', '']
export const ONEC_HEADERS = ['Размещен к закупке', 'Клиент', 'Номер', 'Резевный счет', 'ИНК образцы', 'Валюта', '% оплаты', '% отгрузки', 'Сумма', 'Долг клиента', 'Дата отгрузки, факт']

export const manager: Manager = { id: 'm1', lastName: 'Иванов', firstName: 'Иван', email: 'i@x.ru', manualPay1C: false }

export const mrow = (row: number, number: string, over: Partial<ManagerRow> = {}): ManagerRow => ({
  row,
  manager: 'Иванов Иван',
  number,
  key: number.toUpperCase(),
  customer: 'Альфа, ООО',
  currencyRaw: 'руб.',
  currency: 'RUB',
  invoice: 1000,
  paid: 0,
  shipDate: null,
  pay1C: null,
  plan: { kind: 'empty' },
  comment: '',
  ...over,
})

export const crow = (row: number, number: string, over: Partial<OneCRow> = {}): OneCRow => ({
  row,
  number,
  key: number.toUpperCase(),
  client: 'ООО "Альфа"',
  placed: true,
  reserve: false,
  samples: false,
  currencyRaw: 'руб.',
  payPct: 0,
  shipPct: 0,
  sum: 1000,
  debt: 1000,
  shipDate: null,
  grey: false,
  ...over,
})

/** Лист без Excel: строки с номерами с 1, пустые строки пропущены, как их пропускает readSheet. */
export const sheet = (rows: CellValue[][], fontArgb: (row: number) => string | null = () => null): GridRow[] =>
  rows.map((cells, i) => ({ row: i + 1, cells, fontArgb: fontArgb(i + 1) })).filter((r) => r.cells.some((c) => c instanceof Date || text(c) !== ''))
