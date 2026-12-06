import { join } from 'node:path'
import { REPORTS, reportFileName, resultNames } from '../domain/results'
import type { Settings } from '../domain/types'

/**
 * Папка результатов одной даты отчёта: <результаты>/<ДД.ММ.ГГГГ> — исправленные копии, отчёты, сверка, лог.
 * reports — отчёты по каталогу REPORTS: путь файла и путь шаблона из настроек.
 */
export function resultsFolder(s: Settings) {
  const n = resultNames(s.reportDate)
  const dir = join(s.paths.resultsDir, n.dir)
  return {
    dir,
    copies: join(dir, n.copies),
    compare: join(dir, n.compare),
    log: join(dir, n.log),
    reports: REPORTS.map((r) => ({ ...r, path: join(dir, reportFileName(r, s.reportDate)), templatePath: s.paths[r.template] })),
  }
}
