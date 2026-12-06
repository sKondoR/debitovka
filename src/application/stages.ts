import { mkdir, rm, stat } from 'node:fs/promises'
import { join } from 'node:path'
import type { ManagerCheck } from '../domain/check'
import { checkManager, planEdit } from '../domain/check'
import { resultNames } from '../domain/files'
import type { Letter } from '../domain/letters'
import { hasSections, renderLetter } from '../domain/letters'
import { DEBT, GENERAL } from '../domain/report'
import type { ManagerTable } from '../domain/rows'
import { managerTable, oneCTable } from '../domain/rows'
import { mappingMemory } from '../domain/settings'
import { greyLog, pairFiles, reviewCheck } from '../domain/stage-a'
import type { ManagerCopy } from '../domain/stage-b'
import { copyFromTable, findCopies, planStageB, ratesLog } from '../domain/stage-b'
import type { Diagnostic, LogLevel, Manager, Mapping, Settings } from '../domain/types'
import { managerFullName } from '../domain/types'
import { formatDate } from '../domain/values'
import { readFolder } from '../infra/files'
import { readSheet, writeManagerCopy, writeReport } from '../infra/xlsx'

export type Log = (level: LogLevel, text: string) => void

export const logAll = (log: Log, list: Diagnostic[]) => {
  for (const d of list) log(d.level, d.text)
}

/** Папка результатов одной даты отчёта: <результаты>/<ДД.ММ.ГГГГ> — копии, отчёты ОБЩАЯ и ДЗ, сверка, лог. */
export function resultsFolder(s: Settings) {
  const n = resultNames(s.reportDate)
  const dir = join(s.paths.resultsDir, n.dir)
  return { dir, copies: join(dir, n.copies), general: join(dir, n.general), debt: join(dir, n.debt), compare: join(dir, n.compare), log: join(dir, n.log) }
}

async function isDir(p: string) {
  try {
    return (await stat(p)).isDirectory()
  } catch {
    return false
  }
}

export async function isFile(p: string) {
  try {
    return (await stat(p)).isFile()
  } catch {
    return false
  }
}

/** Ошибка записи или удаления файла; файл, открытый в Excel, — понятным текстом. */
export function fileError(err: unknown, action: 'записать' | 'удалить', path: string): Error {
  const code = (err as NodeJS.ErrnoException).code
  return new Error(code === 'EBUSY' || code === 'EPERM' ? `Не удалось ${action} ${path}: файл открыт в Excel. Закройте его и повторите.` : `Не удалось ${action} ${path}: ${(err as Error).message}`)
}

async function requireDirs(pairs: [string, string][]) {
  for (const [path, what] of pairs) {
    if (!path) throw new Error(`Не указана ${what} (вкладка «Конфиг»).`)
    if (!(await isDir(path))) throw new Error(`${what} не найдена: ${path}`)
  }
}

/** Проверка одного менеджера, готовая к одобрению. */
export interface Prepared {
  manager: Manager
  managerFile: { path: string; name: string }
  table: ManagerTable
  check: ManagerCheck
}

/** Этап A, шаг 1: читает файлы менеджеров и 1С и находит, что исправить (задачи 1–3). Ничего не пишет. */
export async function runCheck(s: Settings, log: Log): Promise<Prepared[]> {
  await requireDirs([
    [s.paths.managersDir, 'папка файлов менеджеров'],
    [s.paths.oneCDir, 'папка выгрузок 1С'],
  ])
  if (s.managers.length === 0) throw new Error('Нет ни одного менеджера (вкладка «Менеджеры»).')
  const memory = mappingMemory(s)
  log('info', `Проверка файлов менеджеров на ${formatDate(s.reportDate)}.`)

  const { pairs, diagnostics } = pairFiles(s.managers, { managers: await readFolder(s.paths.managersDir), oneC: await readFolder(s.paths.oneCDir) })
  logAll(log, diagnostics)

  const out: Prepared[] = []
  for (const files of pairs) {
    const { manager } = files
    const managerPath = join(s.paths.managersDir, files.managerFile)
    try {
      const mt = managerTable(await readSheet(managerPath), memory)
      const ct = oneCTable(await readSheet(join(s.paths.oneCDir, files.oneCFile)), memory, s.rules.greyFont)
      const check = checkManager({ manager, managerTable: mt, oneCTable: ct, kopeckThreshold: s.rules.kopeckThreshold, memory })
      const review = reviewCheck(check, files)
      logAll(log, review.diagnostics)
      if (review.ok) out.push({ manager, managerFile: { path: managerPath, name: files.managerFile }, table: mt, check })
    } catch (err) {
      log('error', `${managerFullName(manager)}: не удалось прочитать файлы: ${(err as Error).message}`)
    }
  }
  log('done', `Проверка готова: менеджеров ${out.length} из ${s.managers.length}. Отметьте решения и нажмите «Одобрить выбранное».`)
  return out
}

/** Этап A, шаг 2: исправленные копии и письма по решениям клиента. */
export async function applyCheck(prepared: Prepared[], approved: Set<string>, s: Settings, log: Log): Promise<{ letters: Letter[]; remember: Mapping[] }> {
  await requireDirs([[s.paths.resultsDir, 'папка результатов']])
  const dir = resultsFolder(s).copies
  await mkdir(dir, { recursive: true })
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
      await writeManagerCopy(p.managerFile.path, join(dir, p.managerFile.name), p.table.headerRow, edit)
    } catch (err) {
      log('error', `${name}: не удалось записать копию: ${(err as Error).message}`)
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

/**
 * Сброс этапа B перед новой проверкой: отчёты строятся из копий, а копии сейчас перепишутся.
 * Открытый в Excel отчёт удалить нельзя — тогда проверка не начинается.
 */
export async function resetReports(s: Settings, log: Log) {
  if (!s.paths.resultsDir) return
  const folder = resultsFolder(s)
  for (const p of [folder.general, folder.debt]) {
    if (!(await isFile(p))) continue
    try {
      await rm(p)
      log('info', `Этап 2 сброшен: удалён ${p}. После проверки соберите отчёты заново.`)
    } catch (err) {
      throw fileError(err, 'удалить', p)
    }
  }
}

/** Этап B: читает исправленные копии, пишет ОБЩАЯ и ДЗ по плану planStageB, готовит письма о дате оплаты. */
export async function buildReports(s: Settings, log: Log): Promise<{ letters: Letter[]; files: string[] }> {
  const folder = resultsFolder(s)
  await requireDirs([
    [s.paths.resultsDir, 'папка результатов'],
    [folder.copies, 'папка исправленных копий (сначала выполните «Проверить файлы менеджеров»)'],
  ])
  for (const [p, what] of [
    [s.paths.templateGeneral, 'шаблон ОБЩАЯ'],
    [s.paths.templateDebt, 'шаблон ДЗ'],
  ] as const) {
    if (!p) throw new Error(`Не указан ${what} (вкладка «Конфиг»).`)
    if (!(await isFile(p))) throw new Error(`Не найден ${what}: ${p}`)
  }
  logAll(log, ratesLog(s.rates))
  log('info', `Сборка отчётов на ${formatDate(s.reportDate)} из ${folder.copies}.`)

  const { found, diagnostics } = findCopies(s.managers, await readFolder(folder.copies))
  logAll(log, diagnostics)
  const copies: ManagerCopy[] = []
  for (const { manager, file } of found) {
    try {
      const res = copyFromTable(manager, managerTable(await readSheet(join(folder.copies, file)), []))
      logAll(log, res.diagnostics)
      if (res.copy) copies.push(res.copy)
    } catch (err) {
      log('error', `${managerFullName(manager)}: не удалось прочитать копию: ${(err as Error).message}`)
    }
  }

  const plan = planStageB(copies, s.reportDate)
  logAll(log, plan.diagnostics)
  const common = { rates: s.rates, reportDate: s.reportDate, fills: s.rules.currencyFill }
  await writeReport({ ...common, template: s.paths.templateGeneral, dest: folder.general, layout: GENERAL, ...plan.general })
  log('done', `Сохранён ${folder.general}.`)
  await writeReport({ ...common, template: s.paths.templateDebt, dest: folder.debt, layout: DEBT, sheet: plan.debt.sheet, customers: plan.debt.customers })
  log('done', `Сохранён ${folder.debt}. Заказов в ДЗ: ${plan.debt.sheet.filter((r) => r.kind === 'data').length}.`)

  const letters = plan.letters.map((l) => renderLetter(s.letters, { stage: 'B', manager: l.manager, reportDate: s.reportDate, sections: l.sections }))
  log('done', `Этап B завершён. Писем менеджерам: ${letters.length}.`)
  return { letters, files: [folder.general, folder.debt] }
}
