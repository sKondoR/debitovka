import { mkdir, rm, stat } from 'node:fs/promises'
import { join } from 'node:path'
import type { ManagerCheck } from '../domain/check'
import { checkManager, planEdit } from '../domain/check'
import type { HeaderMatch, ManagerKey } from '../domain/columns'
import type { Letter } from '../domain/letters'
import { renderLetter } from '../domain/letters'
import { DEBT, GENERAL } from '../domain/report'
import { managerTable, oneCTable } from '../domain/rows'
import { byLastName } from '../domain/settings'
import type { ManagerCopy } from '../domain/stage-b'
import { planStageB } from '../domain/stage-b'
import type { Manager, Mapping, Settings } from '../domain/types'
import { managerFullName } from '../domain/types'
import { formatDate } from '../domain/values'
import { findBySurname, startsWithSurname, xlsxFiles } from '../infra/files'
import { readSheet, writeManagerCopy, writeReport } from '../infra/xlsx'

export type LogLevel = 'info' | 'warn' | 'error' | 'done'
export type Log = (level: LogLevel, text: string) => void

/** Папка результатов одной даты отчёта: <результаты>/<ДД.ММ.ГГГГ> — копии, отчёты ОБЩАЯ и ДЗ, лог. */
export function resultsFolder(s: Settings) {
  const date = formatDate(s.reportDate)
  const dir = join(s.paths.resultsDir, date)
  return {
    dir,
    copies: join(dir, 'менеджеры'),
    general: join(dir, `ОБЩАЯ ДЗ ${date}.xlsx`),
    debt: join(dir, `ДЗ ${date}.xlsx`),
    log: join(dir, 'лог.txt'),
  }
}

async function isDir(p: string) {
  try {
    return (await stat(p)).isDirectory()
  } catch {
    return false
  }
}

async function isFile(p: string) {
  try {
    return (await stat(p)).isFile()
  } catch {
    return false
  }
}

async function requireDirs(pairs: [string, string][]) {
  for (const [path, what] of pairs) {
    if (!path) throw new Error(`Не указана ${what} (вкладка «Конфиг»).`)
    if (!(await isDir(path))) throw new Error(`${what} не найдена: ${path}`)
  }
}

/** Файлы в папке, для которых нет карточки менеджера. */
async function orphanFiles(dir: string, managers: Manager[]) {
  return (await xlsxFiles(dir)).filter((n) => !managers.some((m) => startsWithSurname(n, m.lastName)))
}

/** Проверка одного менеджера, готовая к одобрению. */
export interface Prepared {
  manager: Manager
  managerFile: { path: string; name: string }
  headerRow: number
  headers: HeaderMatch<ManagerKey>
  check: ManagerCheck
}

/** Этап A, шаг 1: читает файлы менеджеров и 1С и находит, что исправить (задачи 1–3). Ничего не пишет. */
export async function runCheck(s: Settings, log: Log): Promise<Prepared[]> {
  await requireDirs([
    [s.paths.managersDir, 'папка файлов менеджеров'],
    [s.paths.oneCDir, 'папка выгрузок 1С'],
  ])
  if (s.managers.length === 0) throw new Error('Нет ни одного менеджера (вкладка «Менеджеры»).')
  const memory = s.rules.rememberMappings ? s.mappings : []
  log('info', `Проверка файлов менеджеров на ${formatDate(s.reportDate)}.`)

  for (const n of await orphanFiles(s.paths.managersDir, s.managers)) log('warn', `Файл «${n}» в папке менеджеров: нет карточки менеджера с такой фамилией.`)
  for (const n of await orphanFiles(s.paths.oneCDir, s.managers)) log('warn', `Файл «${n}» в папке 1С: нет карточки менеджера с такой фамилией.`)

  const out: Prepared[] = []
  for (const manager of byLastName(s.managers)) {
    const name = managerFullName(manager)
    const mf = await findBySurname(s.paths.managersDir, manager.lastName, `${name}, файл менеджера`)
    const cf = await findBySurname(s.paths.oneCDir, manager.lastName, `${name}, выгрузка 1С`)
    if (!mf.ok || !cf.ok) {
      for (const r of [mf, cf]) if (!r.ok) log('warn', `${r.error} Менеджер пропущен.`)
      continue
    }
    try {
      const mt = managerTable(await readSheet(mf.path), memory)
      const ct = oneCTable(await readSheet(cf.path), memory, s.rules.greyFont)
      const check = checkManager({ manager, managerTable: mt, oneCTable: ct, kopeckThreshold: s.rules.kopeckThreshold, memory })
      if (check.errors.length) {
        for (const e of check.errors) log('error', `${name}: ${e} Менеджер пропущен.`)
        continue
      }
      for (const n of check.notices) log(n.level, `${name}: ${n.text}`)
      log('info', `${name}: ${mf.name} + ${cf.name} — предложений ${check.proposals.length}, не включено заказов ${check.missing.length}.`)
      out.push({ manager, managerFile: { path: mf.path, name: mf.name }, headerRow: mt.headerRow, headers: mt.headers, check })
    } catch (err) {
      log('error', `${name}: не удалось прочитать файлы: ${(err as Error).message}`)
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
    const edit = planEdit(p.check, approved, p.headers)
    if (edit.skip) {
      log('error', edit.skip)
      continue
    }
    try {
      await writeManagerCopy(p.managerFile.path, join(dir, p.managerFile.name), p.headerRow, edit)
    } catch (err) {
      log('error', `${name}: не удалось записать копию: ${(err as Error).message}`)
      continue
    }
    for (const line of edit.log) log('info', line)
    remember.push(...edit.remember)
    log('done', `${name}: копия сохранена — удалено строк ${edit.deleteRows.length}, исправлено ячеек ${edit.cells.length}.`)
    if (Object.keys(edit.sections).length) letters.push(renderLetter(s.letters, { stage: 'A', manager: p.manager, reportDate: s.reportDate, sections: edit.sections }))
  }

  // Отчёт о серых строках 1С: они пропущены во всех задачах.
  let total = 0
  for (const p of prepared) {
    const grey = p.check.grey
    total += grey.length
    if (!grey.length) continue
    log('info', `${managerFullName(p.manager)}: серых строк 1С пропущено ${grey.length}.`)
    for (const g of grey) log(g.inManagerFile ? 'warn' : 'info', `  ${g.number || 'без номера'} — ${g.client || 'без клиента'}${g.inManagerFile ? ' — есть в файле менеджера' : ''}`)
  }
  log('info', `Серых строк 1С пропущено всего: ${total}.`)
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
      const code = (err as NodeJS.ErrnoException).code
      throw new Error(code === 'EBUSY' || code === 'EPERM' ? `Не удалось удалить ${p}: файл открыт в Excel. Закройте его и повторите.` : `Не удалось удалить ${p}: ${(err as Error).message}`)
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
  for (const c of ['USD', 'EUR', 'CNY'] as const) if (s.rates[c] === null) log('warn', `Курс ${c} не задан: формулы с ним дадут 0.`)
  log('info', `Сборка отчётов на ${formatDate(s.reportDate)} из ${folder.copies}.`)

  const copies: ManagerCopy[] = []
  for (const manager of byLastName(s.managers)) {
    const name = managerFullName(manager)
    const f = await findBySurname(folder.copies, manager.lastName, `${name}, исправленная копия`)
    if (!f.ok) {
      log('warn', `${f.error} Менеджер не попадёт в отчёты.`)
      continue
    }
    try {
      const table = managerTable(await readSheet(f.path), [])
      if (table.headers.missing.length) {
        log('error', `${name}: в копии нет колонок ${table.headers.missing.map((d) => `«${d.title}»`).join(', ')}. Менеджер пропущен.`)
        continue
      }
      for (const p of table.headers.proposals) log('warn', `${name}: колонка «${p.from}» принята за «${p.to}».`)
      copies.push({ manager, rows: table.rows })
    } catch (err) {
      log('error', `${name}: не удалось прочитать копию: ${(err as Error).message}`)
    }
  }

  const plan = planStageB(copies, s.reportDate)
  for (const d of plan.diagnostics) log(d.level, d.text)
  const common = { rates: s.rates, reportDate: s.reportDate, fills: s.rules.currencyFill }
  await writeReport({ ...common, template: s.paths.templateGeneral, dest: folder.general, layout: GENERAL, ...plan.general })
  log('done', `Сохранён ${folder.general}.`)
  await writeReport({ ...common, template: s.paths.templateDebt, dest: folder.debt, layout: DEBT, sheet: plan.debt.sheet, customers: plan.debt.customers })
  log('done', `Сохранён ${folder.debt}. Заказов в ДЗ: ${plan.debt.orders}.`)

  const letters = plan.letters.map((l) => renderLetter(s.letters, { stage: 'B', manager: l.manager, reportDate: s.reportDate, sections: l.sections }))
  log('done', `Этап B завершён. Писем менеджерам: ${letters.length}.`)
  return { letters, files: [folder.general, folder.debt] }
}
