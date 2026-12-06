import { describe, expect, it } from 'vitest'
import { colLetter, colNum, currency, date, firmKey, formatDate, formatMoney, num, orderKey, similarity, text } from './values'

describe('колонки', () => {
  it('буква ↔ номер', () => {
    expect([colNum('A'), colNum('Z'), colNum('AB')]).toEqual([1, 26, 28])
    expect([colLetter(1), colLetter(26), colLetter(28)]).toEqual(['A', 'Z', 'AB'])
  })
})

describe('значения ячеек', () => {
  it('читает дату 1С текстом и число с пробелами', () => {
    expect(date('12.05.2021')).toBe('2021-05-12')
    expect(date(new Date(Date.UTC(2026, 11, 15)))).toBe('2026-12-15')
    expect(num('1 692 336,11')).toBe(1692336.11)
    expect(num('100%')).toBe(100)
  })

  it('не число и не дата — null', () => {
    expect(num('иск')).toBeNull()
    expect(num(null)).toBeNull()
    expect(date('2026-12-05')).toBeNull()
    expect(date('')).toBeNull()
  })

  it('текст ячейки: дата — «ДД.ММ.ГГГГ», пустая — пустая строка', () => {
    expect(text(new Date(Date.UTC(2026, 11, 5)))).toBe('05.12.2026')
    expect(text(null)).toBe('')
    expect(text('  А-1 ')).toBe('А-1')
  })

  it('валюта по началу слова', () => {
    expect(currency('руб.')).toBe('RUB')
    expect(currency('Евро')).toBe('EUR')
    expect(currency('юани')).toBe('CNY')
    expect(currency('тугрик')).toBeNull()
  })

  it('номер заказа без регистра и лишних пробелов', () => {
    expect(orderKey(' итцб  001 ')).toBe('ИТЦБ 001')
  })

  it('дата и сумма для писем и экрана', () => {
    expect(formatDate('2026-12-05')).toBe('05.12.2026')
    expect(formatMoney(1692336.11).replace(/\s/g, ' ')).toBe('1 692 336,11')
    expect(formatMoney(null)).toBe('—')
  })

  it('мелкие отличия названий фирм не важны', () => {
    expect(firmKey('Альфа, ООО')).toBe(firmKey('ООО "Альфа"'))
    expect(firmKey('НИИ ТП')).not.toBe(firmKey('НИИ Точных приборов'))
  })

  it('похожесть строк', () => {
    expect(similarity('сумма', 'сумма')).toBe(1)
    expect(similarity('а', 'б')).toBe(0)
    expect(similarity('сумма счета', 'сумма счета итого')).toBeGreaterThan(0.6)
  })
})
