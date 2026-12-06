import { describe, expect, it } from 'vitest'
import { checkManager, planEdit } from './check'
import { MANAGER_COLUMNS, matchHeaders, ONEC_COLUMNS } from './columns'
import { renderLetter, DEFAULT_LETTERS } from './letters'
import { DEBT, debtBlocks, GENERAL, planCustomers, planSheet, ranges } from './report'
import type { ManagerRow, OneCRow } from './rows'
import { isGreyFont } from './rows'
import type { Manager } from './types'
import { date, firmKey, num } from './values'

const MANAGER_HEADERS = ['Менеджер', '№ заказа', 'Заказчик', 'Валюта', 'Сумма счета', 'Сумма оплаты', 'ДЗ по счету', 'В руб. (USD/EUR)', 'Дата последней реализации', 'Дата платежа (1С)', 'Дата оплаты (план)', '']
const ONEC_HEADERS = ['Размещен к закупке', 'Клиент', 'Номер', 'Резевный счет', 'ИНК образцы', 'Валюта', '% оплаты', '% отгрузки', 'Сумма', 'Долг клиента', 'Дата отгрузки, факт']

const manager: Manager = { id: 'm1', lastName: 'Иванов', firstName: 'Иван', email: 'i@x.ru', manualPay1C: false }

const mrow = (row: number, number: string, over: Partial<ManagerRow> = {}): ManagerRow => ({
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

const crow = (row: number, number: string, over: Partial<OneCRow> = {}): OneCRow => ({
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

const run = (m: ManagerRow[], c: OneCRow[]) =>
  checkManager({
    manager,
    managerHeaders: matchHeaders(MANAGER_HEADERS, MANAGER_COLUMNS, []),
    managerRows: m,
    oneCHeaders: matchHeaders(ONEC_HEADERS, ONEC_COLUMNS, []),
    oneCRows: c,
    kopeckThreshold: 1,
    memory: [],
  })

describe('значения ячеек', () => {
  it('читает дату 1С текстом и число с пробелами', () => {
    expect(date('12.05.2021')).toBe('2021-05-12')
    expect(date(new Date(Date.UTC(2026, 11, 15)))).toBe('2026-12-15')
    expect(num('1 692 336,11')).toBe(1692336.11)
    expect(num('100%')).toBe(100)
  })
  it('мелкие отличия названий фирм не важны', () => {
    expect(firmKey('Альфа, ООО')).toBe(firmKey('ООО "Альфа"'))
    expect(firmKey('НИИ ТП')).not.toBe(firmKey('НИИ Точных приборов'))
  })
  it('серый шрифт узнаётся по близкому цвету', () => {
    expect(isGreyFont('FFA0A0A4', 'A0A0A4')).toBe(true)
    expect(isGreyFont('FF333333', 'A0A0A4')).toBe(false)
    expect(isGreyFont(null, 'A0A0A4')).toBe(false)
  })
})

describe('колонки', () => {
  it('находит колонки по названию и синонимам, в любом порядке', () => {
    const m = matchHeaders(['Дата полной отгрузки (т/н)', 'Номер заказа', 'Клиент', 'Валюта', 'Сумма', 'Сумма оплаты', 'График оплаты план'], MANAGER_COLUMNS, [])
    expect(m.missing).toEqual([])
    expect(m.proposals).toEqual([])
    expect(m.index.shipDate).toBe(0)
    expect(m.index.number).toBe(1)
  })
  it('похожее название — предложение, а из памяти — без вопроса', () => {
    const headers = ['№ заказа', 'Заказчик', 'Валюта', 'Сумма счёта итого', 'Сумма оплаты', 'Дата последней реализации', 'Дата оплаты (план)']
    expect(matchHeaders(headers, MANAGER_COLUMNS, []).proposals.map((p) => p.to)).toEqual(['Сумма счета'])
    const remembered = matchHeaders(headers, MANAGER_COLUMNS, [{ kind: 'column', from: 'Сумма счёта итого', to: 'Сумма счета' }])
    expect(remembered.proposals).toEqual([])
    expect(remembered.remembered).toHaveLength(1)
  })
})

describe('этап A', () => {
  it('задача 1: оплаченный заказ — на одобрение и в письмо после одобрения', () => {
    const c = run([mrow(2, 'А-1'), mrow(3, 'А-2')], [crow(2, 'А-1', { payPct: 100 }), crow(3, 'А-2', { payPct: 50 })])
    const paid = c.proposals.filter((p) => p.kind === 'paid')
    expect(paid.map((p) => p.kind === 'paid' && p.number)).toEqual(['А-1'])
    const edit = planEdit(c, new Set(paid.map((p) => p.id)), matchHeaders(MANAGER_HEADERS, MANAGER_COLUMNS, []))
    expect(edit.deleteRows).toEqual([2])
    expect(edit.sections.paid?.rows[0]?.[0]).toBe('А-1')
  })

  it('задача 2: пустая дата — из 1С и в письмо; другая дата — из 1С, только клиенту', () => {
    const c = run(
      [mrow(2, 'А-1'), mrow(3, 'А-2', { shipDate: '2026-01-01' })],
      [crow(2, 'А-1', { shipPct: 100, shipDate: '2026-11-20' }), crow(3, 'А-2', { shipPct: 100, shipDate: '2026-11-21' })],
    )
    expect(c.dateFixes.map((f) => [f.number, f.date, f.wasEmpty])).toEqual([
      ['А-1', '2026-11-20', true],
      ['А-2', '2026-11-21', false],
    ])
    const edit = planEdit(c, new Set(), matchHeaders(MANAGER_HEADERS, MANAGER_COLUMNS, []))
    expect(edit.sections.shipDate?.rows.map((r) => r[0])).toEqual(['А-1'])
  })

  it('задача 3: все 8 условий', () => {
    const c = run(
      [mrow(2, 'А-1')],
      [
        crow(2, 'А-1', { shipPct: 100, payPct: 0 }), // есть у менеджера
        crow(3, 'Б-1', { shipPct: 100, payPct: 50 }), // в письмо
        crow(4, 'Б-2', { shipPct: 100, payPct: 50, reserve: true }),
        crow(5, 'Б-3', { shipPct: 100, payPct: 50, samples: true }),
        crow(6, 'Б-4', { shipPct: 100, payPct: 50, placed: false }),
        crow(7, 'Б-5', { shipPct: 100, payPct: 50, debt: 0.5 }),
        crow(8, 'Б-6', { shipPct: 100, payPct: 50, grey: true }),
        crow(9, 'Б-7', { shipPct: 90, payPct: 50 }),
        crow(10, 'Б-8', { shipPct: 100, payPct: 100 }),
      ],
    )
    expect(c.missing.map((r) => r.number)).toEqual(['Б-1'])
  })

  it('серые строки пропускаются во всех задачах и попадают в список', () => {
    const c = run([mrow(2, 'А-1')], [crow(2, 'А-1', { payPct: 100, shipPct: 100, shipDate: '2026-11-20', grey: true })])
    expect(c.proposals.filter((p) => p.kind === 'paid')).toEqual([])
    expect(c.dateFixes).toEqual([])
    expect(c.grey).toEqual([{ number: 'А-1', client: 'ООО "Альфа"', inManagerFile: true }])
  })

  it('повтор номера в 1С: строка выбирается по сумме', () => {
    const c = run([mrow(2, 'А-1', { invoice: 500 })], [crow(2, 'А-1', { sum: 1000, payPct: 0 }), crow(3, 'А-1', { sum: 500.4, payPct: 100 })])
    expect(c.notices.some((n) => n.kind === 'repeat')).toBe(true)
    expect(c.proposals.filter((p) => p.kind === 'paid')).toHaveLength(1)

    const none = run([mrow(2, 'А-1', { invoice: 700 })], [crow(2, 'А-1', { sum: 1000, payPct: 100 }), crow(3, 'А-1', { sum: 500, payPct: 100 })])
    expect(none.notices.some((n) => n.kind === 'repeatUnresolved')).toBe(true)
    expect(none.proposals.filter((p) => p.kind === 'paid')).toEqual([])
    expect(none.missing).toEqual([])
  })

  it('названия фирм: мелкое отличие — молча, другое — на одобрение', () => {
    const c = run([mrow(2, 'А-1'), mrow(3, 'А-2', { customer: 'НИИ ТП' })], [crow(2, 'А-1'), crow(3, 'А-2', { client: 'АО "НИИ Точных приборов"' })])
    expect(c.firmFixes).toEqual([{ row: 2, to: 'ООО "Альфа"' }])
    expect(c.proposals.filter((p) => p.kind === 'firm')).toHaveLength(1)
  })

  it('дубли номеров — предупреждение и раздел письма', () => {
    const c = run([mrow(2, 'А-1'), mrow(3, 'а-1')], [])
    expect(c.dupes).toEqual([{ number: 'А-1', customer: 'Альфа, ООО', count: 2 }])
  })

  it('неодобренная обязательная колонка — менеджер пропускается', () => {
    const headers = ['№ заказа', 'Заказчик', 'Валюта', 'Сумма счёта итого', 'Сумма оплаты', 'Дата последней реализации', 'Дата оплаты (план)']
    const mh = matchHeaders(headers, MANAGER_COLUMNS, [])
    const c = checkManager({ manager, managerHeaders: mh, managerRows: [], oneCHeaders: matchHeaders(ONEC_HEADERS, ONEC_COLUMNS, []), oneCRows: [], kopeckThreshold: 1, memory: [] })
    expect(planEdit(c, new Set(), mh).skip).toMatch(/Сумма счета/)
  })
})

describe('этап B', () => {
  it('сливает соседние строки в диапазоны', () => {
    expect(ranges('E', [5, 6, 8])).toBe('E5:E6,E8')
    expect(ranges('E', [2])).toBe('E2')
  })

  const blocks = [
    {
      managerName: 'Иванов Иван',
      manualPay1C: false,
      rows: [
        mrow(2, 'А-1', { shipDate: '2026-11-20', pay1C: '2026-12-05', plan: { kind: 'date', date: '2026-12-20' } }),
        mrow(3, 'А-2', { currency: 'USD', currencyRaw: 'USD', shipDate: '2026-10-01', plan: { kind: 'text', text: 'иск выигран' } }),
        mrow(4, 'А-3', { shipDate: '2026-11-01', pay1C: '2026-12-10', plan: { kind: 'date', date: '2026-12-01' } }),
        mrow(5, 'А-4', { plan: { kind: 'date', date: '2026-12-01' } }),
      ],
    },
  ]

  it('ОБЩАЯ: формулы строк, ИТОГО по валютам, всё в рублях, ВСЕГО', () => {
    const rows = planSheet(blocks, GENERAL)
    expect(rows[0]!.cells.G).toEqual({ formula: 'E2-F2' })
    expect(rows[1]!.cells.H).toEqual({ formula: 'G3*$K$1' })
    const usd = rows.find((r) => r.kind === 'total' && r.currency === 'USD')!
    expect(usd.cells.E).toEqual({ formula: 'SUM(E3)' })
    const rub = rows.find((r) => r.kind === 'total' && r.currency === 'RUB')!
    expect(rub.cells.E).toEqual({ formula: 'SUM(E2,E4:E5)' })
    expect(rows.find((r) => r.kind === 'totalRub')!.cells.E).toEqual({ formula: 'E7+E6*$K$1' })
    expect(rows.find((r) => r.kind === 'grand' && r.currency === 'USD')!.cells.E).toEqual({ formula: 'SUM(E6)' })
    expect(rows.find((r) => r.kind === 'grand' && r.currency === 'CNY')!.cells.E).toEqual({ formula: '0' })
  })

  it('ДЗ: отгруженные, дата платежа (1С) не позже даты отчёта или пустая; план не влияет', () => {
    const dz = debtBlocks(blocks, '2026-12-05')
    // А-3: платёж 1С 10.12 — позже даты отчёта, удалён, хотя план 01.12 прошёл. А-1: платёж 05.12 — оставлен, хотя план 20.12.
    expect(dz[0]!.rows.map((r) => r.number)).toEqual(['А-2', 'А-1'])
    const sheet = planSheet(dz, DEBT)
    expect(sheet[0]!.cells.H).toEqual({ formula: 'G2*$L$1' })
    expect(sheet[0]!.planWarn).toBe(true)
    expect(sheet[0]!.pay1CWarn).toBe(true)
    expect(sheet[1]!.pay1CWarn).toBe(false)
  })

  it('ЗАКАЗЧИКИ ИТОГО ДЗ: SUMIFS по первому листу', () => {
    const sheet = planSheet(blocks, GENERAL)
    const cust = planCustomers(blocks, GENERAL, sheet)
    expect(cust).toHaveLength(2)
    const d = (cust[0]!.cells.D as { formula: string }).formula
    expect(d).toContain(`SUMIFS('Дебиторка'!$G$2:$G$`)
    expect(d).toContain(`SUMIFS('Дебиторка'!$H$2:$H$`)
  })

  it('письмо: разделы с таблицами, пустые не выводятся', () => {
    const l = renderLetter(DEFAULT_LETTERS, {
      id: 'x',
      stage: 'B',
      managerName: 'Иванов Иван',
      firstName: 'Иван',
      email: 'i@x.ru',
      reportDate: '05.12.2026',
      sections: { plan: { columns: ['№ заказа'], rows: [['А-1']] } },
    })
    expect(l.subject).toContain('05.12.2026')
    expect(l.html).toContain('<table')
    expect(l.html).toContain('Иван')
    expect(l.html).not.toContain('Оплаченные заказы')
  })
})
