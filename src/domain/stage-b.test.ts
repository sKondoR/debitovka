import { describe, expect, it } from 'vitest'
import { MANAGER_COLUMNS, matchHeaders } from './columns'
import { copyFromTable, findCopies, planStageB, ratesLog, staleCopies } from './stage-b'
import { manager, MANAGER_HEADERS, mrow } from './test-fixtures'

describe('этап B: копии', () => {
  const petrov = { ...manager, id: 'm2', lastName: 'Петров', firstName: 'Пётр' }

  it('копия каждого менеджера по алфавиту; нет копии — менеджер не попадёт в отчёты', () => {
    const r = findCopies([petrov, manager], { dir: 'out', names: ['Петров ДЗ.xlsx'] })
    expect(r.found).toEqual([{ manager: petrov, file: 'Петров ДЗ.xlsx' }])
    expect(r.diagnostics).toEqual([{ level: 'warn', text: expect.stringContaining('Иванов Иван, исправленная копия: нет файла') as string }])
    expect(r.diagnostics[0]!.text).toMatch(/Менеджер не попадёт в отчёты\.$/)
  })

  it('копия от прошлой проверки: новая не записана — предупреждение, записанная — молча', () => {
    const found = [{ manager }, { manager: petrov }]
    expect(staleCopies(found, new Set([manager.id]))).toEqual([{ level: 'warn', text: expect.stringMatching(/^Петров Пётр: новая копия не записана, осталась копия от прошлой проверки\. Она попадёт в отчёты\./) as string }])
    expect(staleCopies(found, new Set([manager.id, petrov.id]))).toEqual([])
  })

  it('несколько копий на фамилию — ошибка', () => {
    const r = findCopies([manager], { dir: 'out', names: ['Иванов 1.xlsx', 'Иванов 2.xlsx'] })
    expect(r.found).toEqual([])
    expect(r.diagnostics.map((d) => d.level)).toEqual(['error'])
  })

  it('пустой курс — предупреждение', () => {
    expect(ratesLog({ USD: 80, EUR: null, CNY: 11 })).toEqual([{ level: 'warn', text: 'Курс EUR не задан: формулы с ним дадут 0.' }])
    expect(ratesLog({ USD: 80, EUR: 90, CNY: 11 })).toEqual([])
  })

  it('копия без обязательных колонок — менеджер пропущен', () => {
    const r = copyFromTable(manager, { headerRow: 1, headers: matchHeaders(['№ заказа'], MANAGER_COLUMNS, []), rows: [] })
    expect(r.copy).toBeNull()
    expect(r.diagnostics).toHaveLength(1)
    expect(r.diagnostics[0]!.level).toBe('error')
    expect(r.diagnostics[0]!.text).toContain('«Заказчик»')
  })

  it('похожее название колонки в копии — принимается с предупреждением', () => {
    const headers = ['№ заказа', 'Заказчик', 'Валюта', 'Сумма счёта итого', 'Сумма оплаты', 'Дата последней реализации', 'Дата оплаты (план)']
    const rows = [mrow(2, 'А-1')]
    const r = copyFromTable(manager, { headerRow: 1, headers: matchHeaders(headers, MANAGER_COLUMNS, []), rows })
    expect(r.copy).toEqual({ manager, rows })
    expect(r.diagnostics).toEqual([{ level: 'warn', text: 'Иванов Иван: колонка «Сумма счёта итого» принята за «Сумма счета».' }])
  })

  it('точные колонки — без сообщений', () => {
    const r = copyFromTable(manager, { headerRow: 1, headers: matchHeaders(MANAGER_HEADERS, MANAGER_COLUMNS, []), rows: [] })
    expect(r.copy).not.toBeNull()
    expect(r.diagnostics).toEqual([])
  })
})

describe('этап B: отчёты и письма', () => {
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
})
