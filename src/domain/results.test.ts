import { describe, expect, it } from 'vitest'
import { DEBT, GENERAL } from './report'
import { compareCopyName, REPORTS, reportFileName, resultNames } from './results'

describe('папка результатов', () => {
  it('имена по дате отчёта', () => {
    expect(resultNames('2026-12-05')).toEqual({ dir: '05.12.2026', copies: 'менеджеры', compare: 'сверка', log: 'лог.txt' })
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
