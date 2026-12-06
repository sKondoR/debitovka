import { describe, expect, it } from 'vitest'
import { evaluateBook } from './formula'
import type { BookCell, BookSheet, CellValue } from './types'

const f = (formula: string, result?: CellValue): BookCell => ({ formula, result })

describe('вычисление формул отчёта', () => {
  const sheet: BookSheet = {
    name: 'Дебиторка',
    cells: [
      ['Менеджер', 'Валюта', 'Счёт', 'Оплата', 'ДЗ', 'В руб.', null, 80],
      ['Иванов Иван', 'руб.', 1000, 200, f('C2-D2'), null],
      ['Иванов Иван', 'USD', 10, 0, f('C3-D3'), f('E3*$H$1')],
      ['Иванов Иван', 'руб.', f('SUM(C2,D2:D2)+C3*$H$1'), null, f('C4-D4')],
      [null, null, f('SUBTOTAL(9,C2:C4)'), null, f('SUBTOTAL(9,C2:C5)')],
    ],
  }
  const customers: BookSheet = {
    name: 'ЗАКАЗЧИКИ ИТОГО ДЗ',
    cells: [
      ['Менеджер', 'Сумма'],
      ['Иванов Иван', f(`SUMIFS('Дебиторка'!$E$2:$E$4,'Дебиторка'!$A$2:$A$4,A2,'Дебиторка'!$B$2:$B$4,"руб.")+SUMIFS('Дебиторка'!$F$2:$F$4,'Дебиторка'!$A$2:$A$4,A2,'Дебиторка'!$B$2:$B$4,"USD")`)],
    ],
  }
  const [s1, s2] = evaluateBook([sheet, customers])

  it('арифметика, абсолютные ссылки, SUM по списку и диапазону', () => {
    expect(s1![1]![4]).toBe(800)
    expect(s1![2]![5]).toBe(800)
    expect(s1![3]![2]).toBe(2000)
    expect(s1![3]![4]).toBe(2000)
  })

  it('SUBTOTAL(9) не считает ячейки с SUBTOTAL', () => {
    expect(s1![4]![2]).toBe(3010)
    expect(s1![4]![4]).toBe(3010)
  })

  it('SUMIFS по другому листу', () => {
    expect(s2![1]![1]).toBe(800 + 2000 + 800)
  })

  it('SUMIFS: текст «123» и число 123 — одно условие, регистр не важен', () => {
    const [s] = evaluateBook([{ name: 'Л', cells: [[123, 5, f('SUMIFS(B1:B2,A1:A2,"123")')], ['РУБ.', 7, f('SUMIFS(B1:B2,A1:A2,"руб.")')], [null, null, f('SUMIFS(B1:B2,A1:A2,123)')]] }])
    expect([s![0]![2], s![1]![2], s![2]![2]]).toEqual([5, 7, 5])
  })

  it('приоритет как в Excel: -2^2 = 4, 2^-1, проценты и .5', () => {
    const [s] = evaluateBook([{ name: 'Л', cells: [[f('-2^2'), f('2^-1'), f('200*10%'), f('.5*4')]] }])
    expect(s![0]).toEqual([4, 0.5, 20, 2])
  })

  it('ошибка в ячейке переходит в сумму и арифметику', () => {
    const [s] = evaluateBook([{ name: 'Л', cells: [[1, f('VLOOKUP(1,A1:A1,1)'), f('SUM(A1:B1)'), f('B1+1'), '#N/A', f('SUM(A1,E1)')]] }])
    expect(s![0]![2]).toBe('#НЕ ВЫЧИСЛЕНО: =VLOOKUP(1,A1:A1,1)')
    expect(s![0]![3]).toBe('#НЕ ВЫЧИСЛЕНО: =VLOOKUP(1,A1:A1,1)')
    expect(s![0]![5]).toBe('#N/A')
  })

  it('SUMIFS со сравнением или подстановочным знаком — не вычисляется, а не даёт неверную сумму', () => {
    const [s] = evaluateBook([{ name: 'Л', cells: [['а', 5, f('SUMIFS(B1:B1,A1:A1,">0")'), f('SUMIFS(B1:B1,A1:A1,"а*")')]] }])
    expect(String(s![0]![2])).toMatch(/^#НЕ ВЫЧИСЛЕНО/)
    expect(String(s![0]![3])).toMatch(/^#НЕ ВЫЧИСЛЕНО/)
  })

  it('сохранённый результат Excel важнее вычисления', () => {
    const [s] = evaluateBook([{ name: 'Л', cells: [[1, f('A1+1', 99)]] }])
    expect(s![0]![1]).toBe(99)
  })

  it('неизвестная функция и цикл — текст с формулой, деление на ноль — #DIV/0!', () => {
    const [s] = evaluateBook([{ name: 'Л', cells: [[f('VLOOKUP(A1,B1:B2,1)'), f('C1+1'), f('B1'), f('1/0')]] }])
    expect(s![0]![0]).toBe('#НЕ ВЫЧИСЛЕНО: =VLOOKUP(A1,B1:B2,1)')
    expect(s![0]![2]).toBe('#НЕ ВЫЧИСЛЕНО: =B1')
    expect(s![0]![3]).toBe('#DIV/0!')
  })

  it('ссылка на несуществующий лист — #REF!', () => {
    const [s] = evaluateBook([{ name: 'Л', cells: [[f("'Нет'!A1")]] }])
    expect(s![0]![0]).toBe('#REF!')
  })
})
