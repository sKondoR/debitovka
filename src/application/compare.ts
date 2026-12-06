import { mkdir } from 'node:fs/promises'
import { basename, join } from 'node:path'
import type { BookCompare } from '../domain/compare'
import { compareBooks, compareLog } from '../domain/compare'
import type { ReportKey } from '../domain/files'
import { compareCopyName, REPORTS } from '../domain/files'
import type { Settings } from '../domain/types'
import { formatDate } from '../domain/values'
import { readBook, writeMarked } from '../infra/xlsx'
import type { Log } from './io'
import { fileError, isFile, logAll } from './io'
import { resultsFolder } from './stages'

/** Ручные отчёты клиента: путь к файлу по ключу отчёта. Нет ключа — отчёт не сверяется. */
export type ManualReports = Partial<Record<ReportKey, string>>

/** Сверка одного отчёта: итог или ошибка. Ошибка одного отчёта не мешает сверить другой. */
export type ReportCompare = { title: string; appFile: string; manualFile: string } & ({ result: BookCompare; error?: undefined } | { result?: undefined; error: string })

/** Итог сверки для окна; files — покрашенные копии, если их писали. */
export interface CompareView {
  reports: ReportCompare[]
  files: string[]
}

async function compareOne(p: { title: string; appFile: string; manualFile: string }, s: Settings): Promise<BookCompare> {
  if (!(await isFile(p.appFile))) throw new Error(`Нет отчёта приложения ${p.appFile}. Сначала соберите отчёты на ${formatDate(s.reportDate)} (вкладка «Задачи и логи»).`)
  if (!(await isFile(p.manualFile))) throw new Error(`Не найден ваш файл: ${p.manualFile}`)
  try {
    return compareBooks(...(await Promise.all([readBook(p.appFile), readBook(p.manualFile)])))
  } catch (err) {
    throw new Error(`Не удалось прочитать файлы: ${(err as Error).message}`)
  }
}

/**
 * Сверка отчётов приложения за дату отчёта с ручными отчётами клиента.
 * mark: копии обоих файлов с красным фоном в различиях — в <результаты>/<дата>/сверка/. Сами файлы не меняются.
 * Итог сверки пишется в лог только без mark: покраска идёт после «Сверить», её итог уже в логе.
 */
export async function compareReports(s: Settings, manual: ManualReports, mark: boolean, log: Log): Promise<CompareView> {
  if (!s.paths.resultsDir) throw new Error('Не указана папка результатов (вкладка «Конфиг»).')
  const folder = resultsFolder(s)
  const pairs = REPORTS.flatMap((r) => {
    const manualFile = manual[r.key]
    return manualFile ? [{ title: r.title, appFile: folder[r.key], manualFile }] : []
  })
  if (!pairs.length) throw new Error('Выберите хотя бы один свой отчёт: ОБЩАЯ или ДЗ.')

  const reports: ReportCompare[] = []
  for (const p of pairs) {
    try {
      const result = await compareOne(p, s)
      if (!mark) logAll(log, compareLog(p.title, result))
      reports.push({ ...p, result })
    } catch (err) {
      const error = `Сверка ${p.title}: ${(err as Error).message}`
      log('error', error)
      reports.push({ ...p, error })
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
    try {
      await mkdir(folder.compare, { recursive: true })
    } catch (err) {
      throw new Error(`Не удалось создать папку ${folder.compare}: ${(err as Error).message}`)
    }
    for (const c of copies) {
      try {
        await writeMarked(c.src, c.dest, c.marks, c.recalc)
      } catch (err) {
        throw fileError(err, 'записать', c.dest)
      }
      files.push(c.dest)
    }
    log('done', `Сверка: различия покрашены красным в копиях. Папка: ${folder.compare}.`)
  }
  return { reports, files }
}
