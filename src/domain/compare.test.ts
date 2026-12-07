import { describe, expect, it } from 'vitest'
import { compareBooks, compareLog, withoutComputed, sameValue, showValue } from './compare'
import { GENERAL, type Layout } from './report'
import type { BookSheet } from './types'

const HEAD = ['Менеджер', '№ заказа', 'Заказчик', 'Валюта', 'Сумма счета', 'Сумма оплаты', 'ДЗ по счету']
const book = (...rows: (string | number | null | { formula: string })[][]): BookSheet[] => [{ name: 'Дебиторка', cells: [HEAD, ...rows] }]

describe('сверка: значения', () => {
  it('числа до полкопейки, пусто = 0, даты по дню, текст без лишних пробелов', () => {
    expect(sameValue(100.001, 100)).toBe(true)
    expect(sameValue(100.01, 100)).toBe(false)
    expect(sameValue(null, 0)).toBe(true)
    expect(sameValue(new Date(Date.UTC(2026, 11, 5)), '05.12.2026')).toBe(true)
    expect(sameValue(new Date(Date.UTC(2026, 11, 5)), null)).toBe(false)
    expect(sameValue(' иск  выигран', 'иск выигран')).toBe(true)
    expect(sameValue('иск выигран', null)).toBe(false)
    // Текст и число равны, только если совпадает запись, — как в ключе строки (orderKey).
    expect(sameValue('00123', 123)).toBe(false)
    expect(sameValue('1000', 1000)).toBe(true)
    // В колонке сумм число, записанное текстом, — то же число.
    expect(sameValue('1 692 336,11', 1692336.11, true)).toBe(true)
    expect(sameValue('1 692 336,11', 1692336.11)).toBe(false)
    expect(sameValue('нет', 0, true)).toBe(false)
  })

  it('показ значений', () => {
    expect(showValue(null)).toBe('—')
    expect(showValue(new Date(Date.UTC(2026, 11, 5)))).toBe('05.12.2026')
  })

})

describe('сверка: строки', () => {
  it('ключ строки — по раскладке отчёта', () => {
    const app = book(['Иванов Иван', 'А-1', 'Альфа', 'руб.', 1000])
    const manual = book(['Иванов Иван', 'А-9', 'Альфа', 'руб.', 1000])
    expect(compareBooks(app, manual, GENERAL).sheets[0]!.rows.map((r) => [r.appRow, r.manualRow])).toEqual([
      [2, null],
      [null, 2],
    ])
    // Номер заказа в другой колонке: строки связываются, B — различие в ячейке.
    const moved: Layout = { ...GENERAL, number: 'E' }
    expect(compareBooks(app, manual, moved).sheets[0]!.rows.map((r) => r.cells.map((c) => c.col))).toEqual([[2]])
  })

  it('строки связываются по ключу, а не по номеру: лишняя строка не сдвигает сверку', () => {
    const app = book(['Иванов Иван', 'А-1', 'Альфа', 'руб.', 1000, 200, { formula: 'E2-F2' }], ['Иванов Иван', 'А-2', 'Бета', 'руб.', 500, 0, { formula: 'E3-F3' }])
    const manual = book(['Иванов Иван', 'А-0', 'Гамма', 'руб.', 1, 0, 1], ['Иванов Иван', 'А-1', 'Альфа', 'руб.', 1000, 200, 800], ['Иванов Иван', 'А-2', 'Бета', 'руб.', 500, 100, 400])
    const r = compareBooks(app, manual, GENERAL)
    const s = r.sheets[0]!
    expect(s.appRows).toBe(3)
    expect(s.manualRows).toBe(4)
    expect(s.rows).toEqual([
      { appRow: 3, manualRow: 4, label: 'Иванов Иван · А-2 · Бета · руб.', cells: [{ col: 6, app: 0, manual: 100, computed: false }, { col: 7, app: 500, manual: 400, computed: false }] },
      { appRow: null, manualRow: 2, label: 'Иванов Иван · А-0 · Гамма · руб.', cells: [] },
    ])
    expect(r.marks.app).toEqual([{ sheet: 0, row: 3, cols: [6, 7] }])
    expect(r.marks.manual).toEqual([
      { sheet: 0, row: 4, cols: [6, 7] },
      { sheet: 0, row: 2, cols: [1, 2, 3, 4, 5, 6, 7] },
    ])
  })

  it('формула в обоих файлах — пересчёт; число вместо формулы — правка', () => {
    const app = book(['Иванов Иван', 'А-1', 'Альфа', 'руб.', 1000, 200, { formula: 'E2-F2' }], ['Иванов Иван', 'ИТОГО:', null, 'руб.', { formula: 'SUM(E2)' }, { formula: 'SUM(F2)' }])
    // Своя правка — F2; G2 и ИТОГО пересчитались по формулам. E3 — число вместо формулы: это правка.
    const manual = book(['Иванов Иван', 'А-1', 'Альфа', 'руб.', 1000, 300, { formula: 'E2-F2' }], ['Иванов Иван', 'ИТОГО:', null, 'руб.', 999, { formula: 'SUM(F2)' }])
    const r = compareBooks(app, manual, GENERAL)
    expect(r.sheets[0]!.rows.map((row) => row.cells.map((c) => [c.col, c.computed]))).toEqual([
      [
        [6, false],
        [7, true],
      ],
      [
        [5, false],
        [6, true],
      ],
    ])
    expect(compareLog('ОБЩАЯ', r)[0]!.text).toBe('Сверка ОБЩАЯ: различий в ячейках 4 (из них пересчёт формул 2), строк только у приложения 0, только в вашем файле 0.')
  })

  it('без пересчёта: строка только с пересчётом скрыта, строка без пары остаётся', () => {
    const cell = (col: number, computed: boolean) => ({ col, app: 1, manual: 2, computed })
    const rows = [
      { appRow: 2, manualRow: 2, label: 'правка и пересчёт', cells: [cell(6, false), cell(7, true)] },
      { appRow: 3, manualRow: 3, label: 'только пересчёт', cells: [cell(5, true)] },
      { appRow: 4, manualRow: null, label: 'без пары', cells: [] },
    ]
    expect(withoutComputed(rows)).toEqual([
      { ...rows[0], cells: [cell(6, false)] },
      { ...rows[2], cells: [] },
    ])
  })

  it('сумма, записанная текстом, равна числу только в колонках сумм', () => {
    const app = book(['Иванов Иван', 'А-1', 'Альфа', 'руб.', 1000, 200, 800])
    // E–G — колонки сумм: текст «1 000,00» — то же число 1000.
    const manual = book(['Иванов Иван', 'А-1', 'Альфа', 'руб.', '1 000,00', '200', '800,00'])
    expect(compareBooks(app, manual, GENERAL).sheets[0]!.rows).toEqual([])
  })

  it('строка только в отчёте приложения; повторные ключи (ИТОГО) связываются по порядку', () => {
    const app = book(['Иванов Иван', 'ИТОГО:', null, 'руб.', 10], ['Иванов Иван', 'ИТОГО:', null, 'руб.', 20], ['Петров Пётр', 'Б-1', 'Альфа', 'руб.', 5])
    const manual = book(['Иванов Иван', 'ИТОГО:', null, 'руб.', 10], ['Иванов Иван', 'ИТОГО:', null, 'руб.', 21])
    const s = compareBooks(app, manual, GENERAL).sheets[0]!
    expect(s.rows.map((r) => [r.appRow, r.manualRow, r.cells.map((c) => c.col)])).toEqual([
      [3, 3, [5]],
      [4, null, []],
    ])
  })

  it('одинаковые книги — различий нет; лишний лист — заметка', () => {
    const app = book(['Иванов Иван', 'А-1', 'Альфа', 'руб.', 1000])
    const manual = [...book(['Иванов Иван', 'А-1', 'Альфа', 'руб.', 1000]), { name: 'Мой лист', cells: [['x']] }]
    const r = compareBooks(app, manual, GENERAL)
    expect(r.sheets[0]!.rows).toEqual([])
    expect(r.notes).toEqual(['Лист «Мой лист» есть только в вашем файле: он не сверяется.'])
    expect(compareLog('ОБЩАЯ', r)).toEqual([
      { level: 'info', text: 'Сверка ОБЩАЯ: различий нет.' },
      { level: 'warn', text: 'Сверка ОБЩАЯ: Лист «Мой лист» есть только в вашем файле: он не сверяется.' },
    ])
  })

  it('на втором листе ключ — Менеджер и Заказчик', () => {
    const second = (sum: number): BookSheet => ({ name: 'ЗАКАЗЧИКИ ИТОГО ДЗ', cells: [['Менеджер', 'Заказчик', 'Оплата', 'Долг'], ['Иванов Иван', 'Альфа', 1, sum]] })
    const r = compareBooks([...book(), second(5)], [...book(), second(6)], GENERAL)
    expect(r.sheets[1]!.rows).toEqual([{ appRow: 2, manualRow: 2, label: 'Иванов Иван · Альфа', cells: [{ col: 4, app: 5, manual: 6, computed: false }] }])
  })
})
