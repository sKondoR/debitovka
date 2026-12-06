import { describe, expect, it } from 'vitest'
import type { ReportRow } from './report'
import { GENERAL, planCustomers, planSheet, ranges } from './report'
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

  it('ЗАКАЗЧИКИ: один заказчик менеджера — одна строка', () => {
    const blocks = [{ manager, rows: [mrow(2, 'А-1'), mrow(3, 'А-2')] as ReportRow[] }]
    const cust = planCustomers(blocks, GENERAL, planSheet(blocks, GENERAL))
    expect(cust.map((r) => r.kind)).toEqual(['data', 'subtotal'])
    expect(cust[0]!.cells.B).toBe('Альфа, ООО')
  })
})
