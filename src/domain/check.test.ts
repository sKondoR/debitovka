import { describe, expect, it } from 'vitest'
import { checkManager, planEdit } from './check'
import { MANAGER_COLUMNS, matchHeaders, ONEC_COLUMNS } from './columns'
import type { ManagerRow, OneCRow } from './rows'
import { crow, manager, MANAGER_HEADERS, mrow, ONEC_HEADERS } from './test-fixtures'

const run = (m: ManagerRow[], c: OneCRow[]) =>
  checkManager({
    manager,
    managerTable: { headerRow: 1, headers: matchHeaders(MANAGER_HEADERS, MANAGER_COLUMNS, []), rows: m },
    oneCTable: { headerRow: 1, headers: matchHeaders(ONEC_HEADERS, ONEC_COLUMNS, []), rows: c },
    kopeckThreshold: 1,
    memory: [],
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

  it('одобренное название фирмы — в ячейку и в память, отклонённое — в лог', () => {
    const c = run([mrow(3, 'А-2', { customer: 'НИИ ТП' })], [crow(3, 'А-2', { client: 'АО "НИИ Точных приборов"' })])
    const firm = c.proposals.find((p) => p.kind === 'firm')!
    const headers = matchHeaders(MANAGER_HEADERS, MANAGER_COLUMNS, [])
    const yes = planEdit(c, new Set([firm.id]), headers)
    expect(yes.cells).toEqual([{ row: 3, col: 2, value: 'АО "НИИ Точных приборов"', isDate: false }])
    expect(yes.remember).toEqual([{ kind: 'firm', from: 'НИИ ТП', to: 'АО "НИИ Точных приборов"' }])
    const no = planEdit(c, new Set(), headers)
    expect(no.cells).toEqual([])
    expect(no.log[0]).toContain('оставлено по решению клиента')
  })

  it('порог копеек: долг на пороге — в письмо, меньше — нет; сумма повтора на пороге — не совпадает', () => {
    const c = run([], [crow(2, 'Б-1', { shipPct: 100, payPct: 50, debt: 1 }), crow(3, 'Б-2', { shipPct: 100, payPct: 50, debt: 0.99 })])
    expect(c.missing.map((r) => r.number)).toEqual(['Б-1'])

    const edge = run([mrow(2, 'А-1', { invoice: 500 })], [crow(2, 'А-1', { sum: 499 }), crow(3, 'А-1', { sum: 501 })])
    expect(edge.notices.map((n) => n.kind)).toContain('repeatUnresolved')
    const near = run([mrow(2, 'А-1', { invoice: 500 })], [crow(2, 'А-1', { sum: 499.01 }), crow(3, 'А-1', { sum: 501 })])
    expect(near.notices.map((n) => n.kind)).toContain('repeat')
  })

  it('одобренная колонка файла менеджера — в шапку копии и в память; колонка 1С — только в память', () => {
    const headers = ['№ заказа', 'Заказчик', 'Валюта', 'Сумма счёта итого', 'Сумма оплаты', 'Дата последней реализации', 'Дата оплаты (план)']
    const mh = matchHeaders(headers, MANAGER_COLUMNS, [])
    const c = checkManager({
      manager,
      managerTable: { headerRow: 1, headers: mh, rows: [] },
      oneCTable: { headerRow: 1, headers: matchHeaders(ONEC_HEADERS.map((h) => (h === 'Долг клиента' ? 'Долг клиента итого' : h)), ONEC_COLUMNS, []), rows: [] },
      kopeckThreshold: 1,
      memory: [],
    })
    const edit = planEdit(c, new Set(c.proposals.map((p) => p.id)), mh)
    expect(edit.skip).toBeNull()
    expect(edit.headers).toEqual([{ index: 3, to: 'Сумма счета' }])
    expect(edit.remember).toEqual([
      { kind: 'column', from: 'Сумма счёта итого', to: 'Сумма счета' },
      { kind: 'column', from: 'Долг клиента итого', to: 'Долг клиента' },
    ])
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
