import { describe, expect, it } from 'vitest'
import { compareCopyName, duplicateSurnames, matchFile, orphanFiles, resultNames, startsWithSurname, workbooks } from './files'
import { manager } from './test-fixtures'

describe('поиск файлов по фамилии', () => {
  it('фамилия в начале имени, без учёта регистра, ё = е', () => {
    expect(startsWithSurname('Иванов ДЗ 01.12.xlsx', 'Иванов')).toBe(true)
    expect(startsWithSurname('иванов_дз.xlsx', ' Иванов ')).toBe(true)
    expect(startsWithSurname('Семенов ДЗ.xlsx', 'Семёнов')).toBe(true)
  })

  it('другая фамилия с тем же началом — не тот файл', () => {
    expect(startsWithSurname('Иванова ДЗ.xlsx', 'Иванов')).toBe(false)
    expect(startsWithSurname('ДЗ Иванов.xlsx', 'Иванов')).toBe(false)
    expect(startsWithSurname('Иванов.xlsx', '')).toBe(false)
  })

  it('только книги Excel, без временных файлов Excel', () => {
    expect(workbooks(['Иванов.xlsx', '~$Иванов.xlsx', 'Иванов.XLSX', 'Иванов.xls', 'лог.txt'])).toEqual(['Иванов.xlsx', 'Иванов.XLSX'])
  })

  it('один файл — найден; нет файла — предупреждение, несколько — ошибка', () => {
    expect(matchFile({ dir: 'D', names: ['Иванов ДЗ.xlsx', 'Петров ДЗ.xlsx'] }, 'Иванов', 'Иванов Иван, файл менеджера')).toEqual({ ok: true, name: 'Иванов ДЗ.xlsx' })
    expect(matchFile({ dir: 'D', names: [] }, 'Иванов', 'Иванов Иван, файл менеджера')).toEqual({
      ok: false,
      level: 'warn',
      error: 'Иванов Иван, файл менеджера: нет файла, имя которого начинается с «Иванов», в папке D.',
    })
    const many = matchFile({ dir: 'D', names: ['Иванов 1.xlsx', 'Иванов 2.xlsx'] }, 'Иванов', 'x')
    expect(many).toMatchObject({ ok: false, level: 'error' })
    expect(!many.ok && many.error).toContain('несколько файлов на фамилию «Иванов» (Иванов 1.xlsx, Иванов 2.xlsx)')
  })

  it('файлы без карточки менеджера', () => {
    expect(orphanFiles(['Иванов ДЗ.xlsx', 'Петров ДЗ.xlsx'], [manager])).toEqual(['Петров ДЗ.xlsx'])
  })
})

describe('карточки менеджеров', () => {
  it('повтор фамилии отмечается со второй карточки; пустая фамилия — не повтор', () => {
    const list = [
      { ...manager, id: 'a', lastName: 'Семёнов' },
      { ...manager, id: 'b', lastName: ' семенов ' },
      { ...manager, id: 'c', lastName: '' },
      { ...manager, id: 'd', lastName: '' },
      { ...manager, id: 'e', lastName: 'Петров' },
    ]
    expect([...duplicateSurnames(list)]).toEqual(['b'])
  })
})

describe('папка результатов', () => {
  it('имена по дате отчёта', () => {
    expect(resultNames('2026-12-05')).toEqual({ dir: '05.12.2026', copies: 'менеджеры', general: 'ОБЩАЯ ДЗ 05.12.2026.xlsx', debt: 'ДЗ 05.12.2026.xlsx', compare: 'сверка', log: 'лог.txt' })
    expect(compareCopyName('app', 'ДЗ 05.12.2026.xlsx')).toBe('приложение — ДЗ 05.12.2026.xlsx')
    expect(compareCopyName('manual', 'мой ДЗ.xlsx')).toBe('вручную — мой ДЗ.xlsx')
  })
})
