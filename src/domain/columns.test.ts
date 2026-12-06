import { describe, expect, it } from 'vitest'
import { findHeaderRow, MANAGER_COLUMNS, matchHeaders } from './columns'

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

  it('обязательной колонки нет и предложить нечего — она в missing', () => {
    const m = matchHeaders(['№ заказа', 'Заказчик'], MANAGER_COLUMNS, [])
    expect(m.missing.map((d) => d.key)).toEqual(['currency', 'invoice', 'paid', 'shipDate', 'plan'])
  })

  it('строка шапки — где больше всего точных названий', () => {
    expect(findHeaderRow([['Дебиторка на 01.12'], [], ['№ заказа', 'Заказчик', 'Валюта']], MANAGER_COLUMNS)).toBe(2)
  })
})
