import { describe, expect, it } from 'vitest'
import { DEBT, GENERAL } from './report'
import { compareCopyName, REPORTS, reportFileName, RESULT_NAMES } from './results'

describe('папка результатов', () => {
  it('имена в папке: без папок по датам', () => {
    expect(RESULT_NAMES).toEqual({ copies: 'менеджеры исправленные', compare: 'сверка', log: 'лог.txt' })
    expect(compareCopyName('app', 'ДЗ 05.12.2026.xlsx')).toBe('приложение — ДЗ 05.12.2026.xlsx')
    expect(compareCopyName('manual', 'мой ДЗ.xlsx')).toBe('вручную — мой ДЗ.xlsx')
  })

  it('отчёты: имя файла, шаблон и раскладка', () => {
    expect(REPORTS.map((r) => [r.key, r.title, reportFileName(r, '2026-12-05'), r.template])).toEqual([
      ['general', 'ОБЩАЯ', 'ОБЩАЯ ДЗ 05.12.2026.xlsx', 'templateGeneral'],
      ['debt', 'ДЗ', 'ДЗ 05.12.2026.xlsx', 'templateDebt'],
    ])
    expect(REPORTS.map((r) => r.layout)).toEqual([GENERAL, DEBT])
  })
})
