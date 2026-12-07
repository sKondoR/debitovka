import { dirname, join } from 'node:path'
import { REPORTS, reportFileName, RESULT_NAMES } from '../domain/results'
import type { Settings } from '../domain/types'

/**
 * Где лежат результаты, одни на все даты отчёта. В папке результатов (dir) — только отчёты по каталогу REPORTS.
 * Исправленные копии, сверка и лог — уровнем выше (root), рядом с папками менеджеров и 1С.
 * reports — отчёты на дату отчёта: путь файла и путь шаблона из настроек.
 */
export function resultsFolder(s: Settings) {
  const dir = s.paths.resultsDir
  const root = dirname(dir)
  return {
    dir,
    root,
    copies: join(root, RESULT_NAMES.copies),
    compare: join(root, RESULT_NAMES.compare),
    log: join(root, RESULT_NAMES.log),
    reports: REPORTS.map((r) => ({ ...r, path: join(dir, reportFileName(r, s.reportDate)), templatePath: s.paths[r.template] })),
  }
}
