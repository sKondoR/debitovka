import { describe, expect, it } from 'vitest'
import { isGreyFont, managerTable, oneCTable } from './rows'
import { MANAGER_HEADERS, ONEC_HEADERS, sheet } from './test-fixtures'

describe('серый шрифт', () => {
  it('узнаётся по близкому цвету', () => {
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
