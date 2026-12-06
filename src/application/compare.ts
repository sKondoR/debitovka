import { basename, join } from 'node:path'
import type { BookCompare } from '../domain/compare'
import { compareBooks, compareLog } from '../domain/compare'
import type { Report, ReportKey } from '../domain/results'
import { compareCopyName } from '../domain/results'
import type { Settings } from '../domain/types'
import { formatDate } from '../domain/values'
import type { Books } from './books'
import type { Log } from './io'
import { logAll } from './io'
import { resultsFolder } from './results'

/** Ручные отчёты клиента: путь к файлу по ключу отчёта. Нет ключа — отчёт не сверяется. */
export type ManualReports = Partial<Record<ReportKey, string>>

/** Сверка одного отчёта: итог или ошибка. Ошибка одного отчёта не мешает сверить другой. */
export type ReportCompare = { title: string; appFile: string; manualFile: string } & ({ result: BookCompare; error?: undefined } | { result?: undefined; error: string })

/** Итог сверки для окна; files — покрашенные копии, если их писали. */
export interface CompareView {
  reports: ReportCompare[]
  files: string[]
}

async function compareOne(books: Books, p: { appFile: string; manualFile: string; layout: Report['layout'] }, s: Settings): Promise<BookCompare> {
  if (!(await books.exists(p.appFile))) throw new Error(`Нет отчёта приложения ${p.appFile}. Сначала соберите отчёты на ${formatDate(s.reportDate)} (вкладка «Задачи и логи»).`)
  await books.requireFile(p.manualFile, 'ваш файл')
  const [app, manual] = await Promise.all([books.readBook(p.appFile), books.readBook(p.manualFile)])
  return compareBooks(app, manual, p.layout)
}

/**
 * Сверка отчётов приложения за дату отчёта с ручными отчётами клиента.
 * mark: копии обоих файлов с красным фоном в различиях — в <результаты>/<дата>/сверка/. Сами файлы не меняются.
 * Итог сверки пишется в лог только без mark: покраска идёт после «Сверить», её итог уже в логе.
 */
export async function compareReports(books: Books, s: Settings, manual: ManualReports, mark: boolean, log: Log): Promise<CompareView> {
  await books.requireDir(s.paths.resultsDir, 'папка результатов')
  const folder = resultsFolder(s)
  const pairs = folder.reports.flatMap((r) => {
    const manualFile = manual[r.key]
    return manualFile ? [{ title: r.title, appFile: r.path, manualFile, layout: r.layout }] : []
  })
  if (!pairs.length) throw new Error('Выберите хотя бы один свой отчёт: ОБЩАЯ или ДЗ.')

  const reports: ReportCompare[] = []
  for (const p of pairs) {
    try {
      const result = await compareOne(books, p, s)
      if (!mark) logAll(log, compareLog(p.title, result))
      reports.push({ title: p.title, appFile: p.appFile, manualFile: p.manualFile, result })
    } catch (err) {
      const error = `Сверка ${p.title}: ${(err as Error).message}`
      log('error', error)
      reports.push({ title: p.title, appFile: p.appFile, manualFile: p.manualFile, error })
    }
  }

  const copies = reports.flatMap((r) =>
    mark && r.result
      ? [
          { src: r.appFile, dest: join(folder.compare, compareCopyName('app', basename(r.appFile))), marks: r.result.marks.app, recalc: true },
          { src: r.manualFile, dest: join(folder.compare, compareCopyName('manual', basename(r.manualFile))), marks: r.result.marks.manual, recalc: false },
        ]
      : [],
  )
  const files: string[] = []
  if (copies.length) {
    for (const c of copies) {
      await books.writeMarked(c.src, c.dest, c.marks, c.recalc)
      files.push(c.dest)
    }
    log('done', `Сверка: различия покрашены красным в копиях. Папка: ${folder.compare}.`)
  }
  return { reports, files }
}
