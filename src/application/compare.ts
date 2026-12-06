import { mkdir } from 'node:fs/promises'
import { basename, join } from 'node:path'
import type { BookCompare } from '../domain/compare'
import { compareBooks, compareLog } from '../domain/compare'
import type { Settings } from '../domain/types'
import { formatDate } from '../domain/values'
import { readBook, writeMarked } from '../infra/xlsx'
import type { Log } from './stages'
import { isFile, resultsFolder } from './stages'

/** Ручные отчёты клиента: путь к файлу или пустая строка, если файл не выбран. */
export interface ManualReports {
  general: string
  debt: string
}

export interface ReportCompare {
  title: string
  appFile: string
  manualFile: string
  result: BookCompare
}

/** Итог сверки для окна; files — покрашенные копии, если их писали. */
export interface CompareView {
  reports: ReportCompare[]
  files: string[]
}

/**
 * Сверка отчётов приложения за дату отчёта с ручными отчётами клиента.
 * mark: копии обоих файлов с красным фоном в различиях — в <результаты>/<дата>/сверка/. Сами файлы не меняются.
 */
export async function compareReports(s: Settings, manual: ManualReports, mark: boolean, log: Log): Promise<CompareView> {
  if (!s.paths.resultsDir) throw new Error('Не указана папка результатов (вкладка «Конфиг»).')
  const folder = resultsFolder(s)
  const pairs = [
    { title: 'ОБЩАЯ', appFile: folder.general, manualFile: manual.general },
    { title: 'ДЗ', appFile: folder.debt, manualFile: manual.debt },
  ].filter((p) => p.manualFile)
  if (!pairs.length) throw new Error('Выберите хотя бы один свой отчёт: ОБЩАЯ или ДЗ.')
  for (const p of pairs) {
    if (!(await isFile(p.appFile))) throw new Error(`Нет отчёта приложения ${p.appFile}. Сначала соберите отчёты на ${formatDate(s.reportDate)} (вкладка «Задачи и логи»).`)
    if (!(await isFile(p.manualFile))) throw new Error(`Не найден ваш файл ${p.title}: ${p.manualFile}`)
  }

  const reports: ReportCompare[] = []
  for (const p of pairs) {
    let result: BookCompare
    try {
      result = compareBooks(await readBook(p.appFile), await readBook(p.manualFile))
    } catch (err) {
      throw new Error(`Сверка ${p.title}: не удалось прочитать файлы: ${(err as Error).message}`)
    }
    for (const d of compareLog(p.title, result)) log(d.level, d.text)
    reports.push({ ...p, result })
  }

  const files: string[] = []
  if (mark) {
    await mkdir(folder.compare, { recursive: true })
    for (const r of reports) {
      for (const [src, marks, prefix] of [
        [r.appFile, r.result.marks.app, 'приложение'],
        [r.manualFile, r.result.marks.manual, 'вручную'],
      ] as const) {
        const dest = join(folder.compare, `${prefix} — ${basename(src)}`)
        try {
          await writeMarked(src, dest, marks)
        } catch (err) {
          const code = (err as NodeJS.ErrnoException).code
          throw new Error(code === 'EBUSY' || code === 'EPERM' ? `Не удалось записать ${dest}: файл открыт в Excel. Закройте его и повторите.` : `Не удалось записать ${dest}: ${(err as Error).message}`)
        }
        files.push(dest)
      }
    }
    log('done', `Сверка: различия покрашены красным в копиях. Папка: ${folder.compare}.`)
  }
  return { reports, files }
}
