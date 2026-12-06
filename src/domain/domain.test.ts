import { describe, expect, it } from 'vitest'
import { checkManager, planEdit } from './check'
import { MANAGER_COLUMNS, matchHeaders, ONEC_COLUMNS } from './columns'
import { renderLetter, DEFAULT_LETTERS } from './letters'
import { ranges } from './report'
import type { ManagerRow, OneCRow } from './rows'
import { isGreyFont, managerTable, oneCTable } from './rows'
import { newMappings } from './settings'
import { planStageB } from './stage-b'
import type { CellValue, GridRow, Manager } from './types'
import { date, firmKey, num, text } from './values'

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
    managerTable: { headerRow: 1, headers: matchHeaders(MANAGER_HEADERS, MANAGER_COLUMNS, []), rows: m },
    oneCTable: { headerRow: 1, headers: matchHeaders(ONEC_HEADERS, ONEC_COLUMNS, []), rows: c },
    kopeckThreshold: 1,
    memory: [],
  })

/** Лист без Excel: строки с номерами с 1, пустые строки пропущены, как их пропускает readSheet. */
const sheet = (rows: CellValue[][], fontArgb: (row: number) => string | null = () => null): GridRow[] =>
  rows.map((cells, i) => ({ row: i + 1, cells, fontArgb: fontArgb(i + 1) })).filter((r) => r.cells.some((c) => c instanceof Date || text(c) !== ''))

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

describe('таблицы файлов', () => {
  it('файл менеджера: шапка под заголовком листа, поля по колонкам, итоги и комментарий', () => {
    const t = managerTable(
      sheet([
        ['Дебиторка на 01.12', null],
        [],
        [...MANAGER_HEADERS.slice(0, 11), 'Комментарий'],
        ['Иванов Иван', 'А-1', 'Альфа', 'руб.', 1000, 0, null, null, '20.11.2026', '05.12.2026', 'иск', 'звонил'],
        ['Иванов Иван', 'ИТОГО', null, 'руб.', 1000, 0],
      ]),
      [],
    )
    expect(t.headerRow).toBe(3)
    expect(t.rows).toHaveLength(1)
    expect(t.rows[0]).toMatchObject({ row: 4, number: 'А-1', currency: 'RUB', shipDate: '2026-11-20', pay1C: '2026-12-05', plan: { kind: 'text', text: 'иск' }, comment: 'звонил' })
  })

  it('выгрузка 1С: серые строки по цвету шрифта', () => {
    const t = oneCTable(
      sheet(
        [ONEC_HEADERS, ['Да', 'Альфа', 'А-1', 'Нет', 'Нет', 'руб.', '100%', 100, 1000, 0, '20.11.2026'], ['Да', 'Бета', 'А-2', 'Нет', 'Нет', 'USD', 0, 0, 5, 5, '']],
        (r) => (r === 3 ? 'FFA0A0A4' : 'FF333333'),
      ),
      [],
      'A0A0A4',
    )
    expect(t.rows.map((r) => [r.number, r.payPct, r.shipDate, r.grey])).toEqual([
      ['А-1', 100, '2026-11-20', false],
      ['А-2', 0, null, true],
    ])
  })
})

describe('память сопоставлений', () => {
  it('новые пары без повторов: ни с памятью, ни между собой', () => {
    const known = [{ kind: 'firm' as const, from: 'А', to: 'Б' }]
    const add = [known[0]!, { kind: 'column' as const, from: 'А', to: 'Б' }, { kind: 'column' as const, from: 'А', to: 'Б' }]
    expect(newMappings(known, add)).toEqual([{ kind: 'column', from: 'А', to: 'Б' }])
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
    expect(edit.sections.paid?.[0]?.[0]).toBe('А-1')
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
    // Заменённую дату клиент проверяет сам: уведомление — предупреждение.
    expect(c.notices.map((n) => [n.kind, n.level])).toEqual([
      ['dateInserted', 'info'],
      ['dateReplaced', 'warn'],
    ])
    const edit = planEdit(c, new Set(), matchHeaders(MANAGER_HEADERS, MANAGER_COLUMNS, []))
    expect(edit.sections.shipDate?.map((r) => r[0])).toEqual(['А-1'])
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
    const c = checkManager({
      manager,
      managerTable: { headerRow: 1, headers: mh, rows: [] },
      oneCTable: { headerRow: 1, headers: matchHeaders(ONEC_HEADERS, ONEC_COLUMNS, []), rows: [] },
      kopeckThreshold: 1,
      memory: [],
    })
    expect(c.proposals[0]?.text).toBe('Файл менеджера: колонка «Сумма счёта итого» → «Сумма счета»')
    expect(planEdit(c, new Set(), mh).skip).toMatch(/Сумма счета/)
  })
})

describe('этап B', () => {
  it('сливает соседние строки в диапазоны', () => {
    expect(ranges('E', [5, 6, 8])).toBe('E5:E6,E8')
    expect(ranges('E', [2])).toBe('E2')
  })

  // А-5 с неизвестной валютой не попадает в отчёты: строки листов те же, что без неё.
  const copies = [
    {
      manager,
      rows: [
        mrow(2, 'А-1', { shipDate: '2026-11-20', pay1C: '2026-12-05', plan: { kind: 'date', date: '2026-12-20' } }),
        mrow(3, 'А-2', { currency: 'USD', currencyRaw: 'USD', shipDate: '2026-10-01', plan: { kind: 'text', text: 'иск выигран' } }),
        mrow(4, 'А-3', { shipDate: '2026-11-01', pay1C: '2026-12-10', plan: { kind: 'date', date: '2026-12-01' } }),
        mrow(5, 'А-4', { plan: { kind: 'date', date: '2026-12-01' } }),
        mrow(6, 'А-5', { currency: null, currencyRaw: 'тугрик', shipDate: '2026-11-01' }),
      ],
    },
  ]
  const plan = planStageB(copies, '2026-12-05')

  it('ОБЩАЯ: формулы строк, ИТОГО по валютам, всё в рублях, ВСЕГО', () => {
    const rows = plan.general.sheet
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
    const sheet = plan.debt.sheet
    // А-3: платёж 1С 10.12 — позже даты отчёта, удалён, хотя план 01.12 прошёл. А-1: платёж 05.12 — оставлен, хотя план 20.12.
    expect(sheet.filter((r) => r.kind === 'data').map((r) => r.cells.B)).toEqual(['А-2', 'А-1'])
    expect(sheet[0]!.cells.H).toEqual({ formula: 'G2*$L$1' })
    expect(sheet[0]!.planWarn).toBe(true)
    expect(sheet[0]!.pay1CWarn).toBe(true)
    expect(sheet[1]!.pay1CWarn).toBe(false)
  })

  it('ЗАКАЗЧИКИ ИТОГО ДЗ: SUMIFS по первому листу', () => {
    const cust = plan.general.customers
    expect(cust).toHaveLength(2)
    const d = (cust[0]!.cells.D as { formula: string }).formula
    expect(d).toContain(`SUMIFS('Дебиторка'!$G$2:$G$`)
    expect(d).toContain(`SUMIFS('Дебиторка'!$H$2:$H$`)
  })

  it('письмо о дате оплаты и сообщения для лога', () => {
    // А-2: план текстом и нет даты платежа (1С) — в оба раздела. А-1: план 20.12 ещё не наступил.
    expect(plan.letters).toHaveLength(1)
    expect(plan.letters[0]!.manager).toBe(manager)
    expect(plan.letters[0]!.sections.plan?.map((r) => r[0])).toEqual(['А-2'])
    expect(plan.letters[0]!.sections.pay1C?.map((r) => r[0])).toEqual(['А-2'])
    expect(plan.diagnostics.map((d) => d.level)).toEqual(['error', 'info', 'warn', 'warn'])
    expect(plan.diagnostics[0]!.text).toContain('тугрик')
    expect(plan.diagnostics[1]!.text).toBe('Иванов Иван: заказов 4.')
  })

  it('план, равный дате отчёта, уже прошёл; ручная проверка 1С не убирает раздел «Нет даты платежа (1С)»', () => {
    const manual = { ...manager, manualPay1C: true }
    const p = planStageB(
      [
        {
          manager: manual,
          rows: [
            mrow(2, 'Б-1', { shipDate: '2026-11-01', plan: { kind: 'date', date: '2026-12-05' } }),
            mrow(3, 'Б-2', { shipDate: '2026-11-02', pay1C: '2026-12-01', plan: { kind: 'date', date: '2026-12-06' } }),
          ],
        },
      ],
      '2026-12-05',
    )
    expect(p.letters[0]!.sections.plan?.map((r) => r[0])).toEqual(['Б-1'])
    expect(p.letters[0]!.sections.pay1C?.map((r) => r[0])).toEqual(['Б-1'])
    expect(p.diagnostics.some((d) => d.level === 'warn' && d.text.includes('вручную'))).toBe(true)
  })

  it('письмо: разделы с таблицами по реестру, пустые не выводятся', () => {
    const l = renderLetter(DEFAULT_LETTERS, { stage: 'B', manager, reportDate: '2026-12-05', sections: { plan: [['А-1', 'Альфа', 'руб.', '1 000,00', '—', 'нет']] } })
    expect(l.id).toBe('B-m1')
    expect(l.subject).toContain('05.12.2026')
    expect(l.html).toContain('<table')
    expect(l.html).toContain('Дата оплаты (план)</th>')
    expect(l.html).toContain('Иван')
    expect(l.html).not.toContain('Оплаченные заказы')
  })
})
