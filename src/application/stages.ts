import { join } from 'node:path'
import type { ManagerCheck } from '../domain/check'
import { checkManager, planEdit } from '../domain/check'
import type { Letter } from '../domain/letters'
import { hasSections, renderLetter } from '../domain/letters'
import type { ManagerTable } from '../domain/rows'
import { managerTable, oneCTable } from '../domain/rows'
import { mappingMemory } from '../domain/settings'
import { greyLog, pairFiles, reviewCheck } from '../domain/stage-a'
import type { ManagerCopy } from '../domain/stage-b'
import { copyFromTable, findCopies, planStageB, ratesLog } from '../domain/stage-b'
import type { Manager, Mapping, Settings } from '../domain/types'
import { managerFullName } from '../domain/types'
import { formatDate } from '../domain/values'
import type { Books } from './books'
import type { Log } from './io'
import { logAll } from './io'
import { resultsFolder } from './results'

/** Проверка одного менеджера, готовая к одобрению. */
export interface Prepared {
  manager: Manager
  managerFile: { path: string; name: string }
  table: ManagerTable
  check: ManagerCheck
}

/** Этап A, шаг 1: читает файлы менеджеров и 1С и находит, что исправить (задачи 1–3). Ничего не пишет. */
export async function runCheck(books: Books, s: Settings, log: Log): Promise<Prepared[]> {
  await books.requireDir(s.paths.managersDir, 'папка файлов менеджеров')
  await books.requireDir(s.paths.oneCDir, 'папка выгрузок 1С')
  if (s.managers.length === 0) throw new Error('Нет ни одного менеджера (вкладка «Менеджеры»).')
  const memory = mappingMemory(s)
  log('info', `Проверка файлов менеджеров на ${formatDate(s.reportDate)}.`)

  const { pairs, diagnostics } = pairFiles(s.managers, { managers: await books.folder(s.paths.managersDir), oneC: await books.folder(s.paths.oneCDir) })
  logAll(log, diagnostics)

  const out: Prepared[] = []
  for (const files of pairs) {
    const { manager } = files
    const managerPath = join(s.paths.managersDir, files.managerFile)
    try {
      const mt = managerTable(await books.readSheet(managerPath), memory)
      const ct = oneCTable(await books.readSheet(join(s.paths.oneCDir, files.oneCFile)), memory, s.rules.greyFont)
      const check = checkManager({ manager, managerTable: mt, oneCTable: ct, kopeckThreshold: s.rules.kopeckThreshold, memory })
      const review = reviewCheck(check, files)
      logAll(log, review.diagnostics)
      if (review.ok) out.push({ manager, managerFile: { path: managerPath, name: files.managerFile }, table: mt, check })
    } catch (err) {
      log('error', `${managerFullName(manager)}: ${(err as Error).message}`)
    }
  }
  log('done', `Проверка готова: менеджеров ${out.length} из ${s.managers.length}. Отметьте решения и нажмите «Одобрить выбранное».`)
  return out
}

/** Этап A, шаг 2: исправленные копии и письма по решениям клиента. */
export async function applyCheck(books: Books, prepared: Prepared[], approved: Set<string>, s: Settings, log: Log): Promise<{ letters: Letter[]; remember: Mapping[] }> {
  await books.requireDir(s.paths.resultsDir, 'папка результатов')
  const dir = resultsFolder(s).copies
  const letters: Letter[] = []
  const remember: Mapping[] = []

  for (const p of prepared) {
    const name = managerFullName(p.manager)
    const edit = planEdit(p.check, approved, p.table.headers)
    if (edit.skip) {
      log('error', edit.skip)
      continue
    }
    try {
      await books.writeCopy(p.managerFile.path, join(dir, p.managerFile.name), p.table.headerRow, edit)
    } catch (err) {
      log('error', `${name}: ${(err as Error).message}`)
      continue
    }
    for (const line of edit.log) log('info', line)
    remember.push(...edit.remember)
    log('done', `${name}: копия сохранена — удалено строк ${edit.deleteRows.length}, исправлено ячеек ${edit.cells.length}.`)
    if (hasSections(edit.sections)) letters.push(renderLetter(s.letters, { stage: 'A', manager: p.manager, reportDate: s.reportDate, sections: edit.sections }))
  }

  logAll(log, greyLog(prepared.map((p) => p.check)))
  log('done', `Этап A завершён. Копии: ${dir}. Писем: ${letters.length}.`)
  return { letters, remember }
}

/** Отчёты за дату отчёта, которые лежат в папке результатов. */
export async function builtReports(books: Books, s: Settings): Promise<string[]> {
  if (!s.paths.resultsDir) return []
  const paths = resultsFolder(s).reports.map((r) => r.path)
  const found = await Promise.all(paths.map((p) => books.exists(p)))
  return paths.filter((_, i) => found[i])
}

/**
 * Сброс этапа B перед новой проверкой: отчёты строятся из копий, а копии сейчас перепишутся.
 * Открытый в Excel отчёт удалить нельзя — тогда проверка не начинается.
 */
export async function resetReports(books: Books, s: Settings, log: Log) {
  for (const p of await builtReports(books, s)) {
    await books.remove(p)
    log('info', `Этап 2 сброшен: удалён ${p}. После проверки соберите отчёты заново.`)
  }
}

/** Этап B: читает исправленные копии, пишет отчёты по каталогу REPORTS и плану planStageB, готовит письма о дате оплаты. */
export async function buildReports(books: Books, s: Settings, log: Log): Promise<Letter[]> {
  const folder = resultsFolder(s)
  await books.requireDir(s.paths.resultsDir, 'папка результатов')
  await books.requireDir(folder.copies, 'папка исправленных копий (сначала выполните «Проверить файлы менеджеров»)')
  for (const r of folder.reports) await books.requireFile(r.templatePath, `шаблон ${r.title}`)
  logAll(log, ratesLog(s.rates))
  log('info', `Сборка отчётов на ${formatDate(s.reportDate)} из ${folder.copies}.`)

  const { found, diagnostics } = findCopies(s.managers, await books.folder(folder.copies))
  logAll(log, diagnostics)
  const copies: ManagerCopy[] = []
  for (const { manager, file } of found) {
    try {
      const res = copyFromTable(manager, managerTable(await books.readSheet(join(folder.copies, file)), []))
      logAll(log, res.diagnostics)
      if (res.copy) copies.push(res.copy)
    } catch (err) {
      log('error', `${managerFullName(manager)}: ${(err as Error).message}`)
    }
  }

  const plan = planStageB(copies, s.reportDate)
  logAll(log, plan.diagnostics)
  for (const r of folder.reports) {
    await books.writeReport({ rates: s.rates, reportDate: s.reportDate, fills: s.rules.currencyFill, template: r.templatePath, dest: r.path, layout: r.layout, ...plan[r.key] })
    log('done', `Сохранён ${r.path}.`)
  }

  const letters = plan.letters.map((l) => renderLetter(s.letters, { stage: 'B', manager: l.manager, reportDate: s.reportDate, sections: l.sections }))
  log('done', `Этап B завершён. Заказов в ДЗ: ${plan.debt.sheet.filter((r) => r.kind === 'data').length}. Писем менеджерам: ${letters.length}.`)
  return letters
}
