import { describe, expect, it } from 'vitest'
import type { ReportRow } from './report'
import { DEBT, GENERAL, planCustomers, planSheet, ranges } from './report'
import { manager, mrow } from './test-fixtures'

describe('раскладка отчёта', () => {
  it('сливает соседние строки в диапазоны', () => {
    expect(ranges('E', [5, 6, 8])).toBe('E5:E6,E8')
    expect(ranges('E', [2])).toBe('E2')
  })

  it('без заказов: только ВСЕГО по валютам, сумма в рублях и SUBTOTAL', () => {
    const rows = planSheet([], GENERAL)
    expect(rows.map((r) => r.kind)).toEqual(['grand', 'grand', 'grand', 'grand', 'grandRub', 'blank', 'subtotal'])
    expect(rows.at(-1)!.cells.E).toEqual({ formula: 'SUBTOTAL(9,E2:E6)' })
  })

  it('блок только в рублях — без строки «всё в рублях»', () => {
    const rows = planSheet([{ manager, rows: [mrow(2, 'А-1') as ReportRow] }], GENERAL)
    expect(rows.slice(0, 3).map((r) => r.kind)).toEqual(['data', 'total', 'separator'])
  })

  it('два блока: ВСЕГО по валюте суммирует ИТОГО блоков, рубли — с курсами, SUBTOTAL — до последнего ВСЕГО', () => {
    const petrov = { ...manager, id: 'm2', lastName: 'Петров', firstName: 'Пётр' }
    const rows = planSheet(
      [
        { manager, rows: [mrow(2, 'А-1') as ReportRow] },
        { manager: petrov, rows: [mrow(3, 'Б-1') as ReportRow] },
      ],
      GENERAL,
    )
    // Строки 2–4: блок Иванова, 5–7: блок Петрова, 8–11: ВСЕГО CNY, EUR, USD, RUB, 12: сумма руб.
    expect(rows[3]!.cells.A).toBe('Петров Пётр')
    expect(rows.find((r) => r.kind === 'grand' && r.currency === 'RUB')!.cells.E).toEqual({ formula: 'SUM(E3,E6)' })
    expect(rows.find((r) => r.kind === 'grandRub')!.cells.E).toEqual({ formula: 'E11+E10*$K$1+E9*$L$1+E8*$M$1' })
    expect(rows.at(-1)!.cells.E).toEqual({ formula: 'SUBTOTAL(9,E2:E12)' })
  })

  it('ДЗ: колонка «Дата оплаты (1С)» и её подсветка; в ОБЩАЯ этой колонки нет', () => {
    const manual = { ...manager, manualPay1C: true }
    const blocks = [{ manager: manual, rows: [mrow(2, 'А-1', { pay1C: '2026-12-01', plan: { kind: 'date', date: '2026-12-20' } }), mrow(3, 'А-2')] as ReportRow[] }]
    const debt = planSheet(blocks, DEBT)
    expect(debt[0]).toMatchObject({ cells: { J: { date: '2026-12-01' }, K: { date: '2026-12-20' } }, planWarn: false, manualPay1C: true, pay1CWarn: false })
    expect(debt[1]).toMatchObject({ cells: { J: null, K: null }, planWarn: true, pay1CWarn: true })
    const general = planSheet(blocks, GENERAL)
    expect(general[0]).toMatchObject({ manualPay1C: false, pay1CWarn: false })
    expect(general[0]!.cells.J).toEqual({ date: '2026-12-20' })
  })

  it('ЗАКАЗЧИКИ: один заказчик менеджера — одна строка', () => {
    const blocks = [{ manager, rows: [mrow(2, 'А-1'), mrow(3, 'А-2')] as ReportRow[] }]
    const cust = planCustomers(blocks, GENERAL, planSheet(blocks, GENERAL))
    expect(cust.map((r) => r.kind)).toEqual(['data', 'subtotal'])
    expect(cust[0]!.cells.B).toBe('Альфа, ООО')
  })
})
