import { mkdir } from 'node:fs/promises'
import { basename, join } from 'node:path'
import type { BookCompare } from '../domain/compare'
import { compareBooks, compareLog } from '../domain/compare'
import type { BookSheet, Settings } from '../domain/types'
import { formatDate } from '../domain/values'
import { readBook, writeMarked } from '../infra/xlsx'
import type { Log } from './stages'
import { fileError, isFile, logAll, resultsFolder } from './stages'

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
    let books: [BookSheet[], BookSheet[]]
    try {
      books = await Promise.all([readBook(p.appFile), readBook(p.manualFile)])
    } catch (err) {
      throw new Error(`Сверка ${p.title}: не удалось прочитать файлы: ${(err as Error).message}`)
    }
    const result = compareBooks(...books)
    logAll(log, compareLog(p.title, result))
    reports.push({ ...p, result })
  }

  const files: string[] = []
  if (mark) {
    await mkdir(folder.compare, { recursive: true })
    const copies = reports.flatMap((r) => [
      { src: r.appFile, marks: r.result.marks.app, prefix: 'приложение' },
      { src: r.manualFile, marks: r.result.marks.manual, prefix: 'вручную' },
    ])
    for (const c of copies) {
      const dest = join(folder.compare, `${c.prefix} — ${basename(c.src)}`)
      try {
        await writeMarked(c.src, dest, c.marks)
      } catch (err) {
        throw fileError(err, 'записать', dest)
      }
      files.push(dest)
    }
    log('done', `Сверка: различия покрашены красным в копиях. Папка: ${folder.compare}.`)
  }
  return { reports, files }
}
