import { describe, expect, it } from 'vitest'
import type { ManagerCheck } from './check'
import { greyLog, pairFiles, reviewCheck } from './stage-a'
import { manager } from './test-fixtures'

const petrov = { ...manager, id: 'm2', lastName: 'Петров', firstName: 'Пётр' }

const check = (over: Partial<ManagerCheck> = {}): ManagerCheck => ({
  managerId: 'm1',
  managerName: 'Иванов Иван',
  proposals: [],
  notices: [],
  errors: [],
  dateFixes: [],
  firmFixes: [],
  headerFixes: [],
  missing: [],
  dupes: [],
  grey: [],
  ...over,
})

describe('этап A: файлы', () => {
  it('пары файлов по алфавиту фамилий', () => {
    const r = pairFiles([petrov, manager], {
      managers: { dir: 'M', names: ['Петров ДЗ.xlsx', 'Иванов ДЗ.xlsx'] },
      oneC: { dir: 'C', names: ['Иванов 1С.xlsx', 'Петров 1С.xlsx'] },
    })
    expect(r.pairs.map((p) => [p.manager.id, p.managerFile, p.oneCFile])).toEqual([
      ['m1', 'Иванов ДЗ.xlsx', 'Иванов 1С.xlsx'],
      ['m2', 'Петров ДЗ.xlsx', 'Петров 1С.xlsx'],
    ])
    expect(r.diagnostics).toEqual([])
  })

  it('нет файла в любой из папок — менеджер пропущен, обе причины в логе', () => {
    const r = pairFiles([manager], { managers: { dir: 'M', names: [] }, oneC: { dir: 'C', names: ['Иванов 1.xlsx', 'Иванов 2.xlsx'] } })
    expect(r.pairs).toEqual([])
    expect(r.diagnostics.map((d) => d.level)).toEqual(['warn', 'error'])
    expect(r.diagnostics[0]!.text).toMatch(/^Иванов Иван, файл менеджера: нет файла.*Менеджер пропущен\.$/)
    expect(r.diagnostics[1]!.text).toMatch(/^Иванов Иван, выгрузка 1С: несколько файлов.*Менеджер пропущен\.$/)
  })

  it('файл без карточки — предупреждение, остальные менеджеры проверяются', () => {
    const r = pairFiles([manager], { managers: { dir: 'M', names: ['Иванов.xlsx', 'Сидоров.xlsx'] }, oneC: { dir: 'C', names: ['Иванов.xlsx'] } })
    expect(r.pairs).toHaveLength(1)
    expect(r.diagnostics).toEqual([{ level: 'warn', text: 'Файл «Сидоров.xlsx» в папке менеджеров: нет карточки менеджера с такой фамилией.' }])
  })
})

describe('этап A: лог', () => {
  const files = { manager, managerFile: 'Иванов ДЗ.xlsx', oneCFile: 'Иванов 1С.xlsx' }

  it('ошибки — менеджер пропущен, уведомления не выводятся', () => {
    const r = reviewCheck(check({ errors: ['В выгрузке 1С нет колонки «Номер».'], notices: [{ kind: 'duplicate', level: 'warn', text: 'x' }] }), files)
    expect(r.ok).toBe(false)
    expect(r.diagnostics).toEqual([{ level: 'error', text: 'Иванов Иван: В выгрузке 1С нет колонки «Номер». Менеджер пропущен.' }])
  })

  it('уведомления с их уровнем и итог по менеджеру', () => {
    const r = reviewCheck(check({ notices: [{ kind: 'dateReplaced', level: 'warn', text: 'Заказ А-1: дата заменена.' }] }), files)
    expect(r.ok).toBe(true)
    expect(r.diagnostics).toEqual([
      { level: 'warn', text: 'Иванов Иван: Заказ А-1: дата заменена.' },
      { level: 'info', text: 'Иванов Иван: Иванов ДЗ.xlsx + Иванов 1С.xlsx — предложений 0, не включено заказов 0.' },
    ])
  })

  it('серые строки: по менеджерам и всего; строка из файла менеджера — предупреждение', () => {
    const log = greyLog([
      check({ grey: [{ number: 'А-1', client: 'Альфа', inManagerFile: true }, { number: '', client: '', inManagerFile: false }] }),
      check({ managerName: 'Петров Пётр' }),
    ])
    expect(log).toEqual([
      { level: 'info', text: 'Иванов Иван: серых строк 1С пропущено 2.' },
      { level: 'warn', text: '  А-1 — Альфа — есть в файле менеджера' },
      { level: 'info', text: '  без номера — без клиента' },
      { level: 'info', text: 'Серых строк 1С пропущено всего: 2.' },
    ])
  })
})
