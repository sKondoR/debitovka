import { mkdir, rm, stat } from 'node:fs/promises'
import { join } from 'node:path'
import type { ManagerCheck } from '../domain/check'
import { checkManager, planEdit } from '../domain/check'
import type { HeaderMatch, ManagerKey } from '../domain/columns'
import { MANAGER_COLUMNS, matchHeaders, ONEC_COLUMNS } from '../domain/columns'
import type { Letter } from '../domain/letters'
import { renderLetter } from '../domain/letters'
import type { Block } from '../domain/report'
import { DEBT, debtBlocks, GENERAL, needsNewPlan, pay1CSection, planCustomers, planSection, planSheet } from '../domain/report'
import { managerRows, oneCRows } from '../domain/rows'
import { byLastName } from '../domain/settings'
import type { Manager, Mapping, Settings } from '../domain/types'
import { managerFullName } from '../domain/types'
import { formatDate } from '../domain/values'
import { findBySurname, startsWithSurname, xlsxFiles } from '../infra/files'
import { readGrid, writeManagerCopy, writeReport } from '../infra/xlsx'

export type LogLevel = 'info' | 'warn' | 'error' | 'done'
export type Log = (level: LogLevel, text: string) => void

/** Папка результатов одной даты отчёта: <результаты>/<ДД.ММ.ГГГГ>. */
export const runDir = (s: Settings) => join(s.paths.resultsDir, formatDate(s.reportDate))
export const copiesDir = (s: Settings) => join(runDir(s), 'менеджеры')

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
      const mg = await readGrid(mf.path, MANAGER_COLUMNS)
      const cg = await readGrid(cf.path, ONEC_COLUMNS)
      const headers = matchHeaders(mg.headers, MANAGER_COLUMNS, memory)
      const oneCHeaders = matchHeaders(cg.headers, ONEC_COLUMNS, memory)
      const check = checkManager({
        manager,
        managerHeaders: headers,
        managerRows: managerRows(mg, headers),
        oneCHeaders,
        oneCRows: oneCRows(cg, oneCHeaders, s.rules.greyFont),
        kopeckThreshold: s.rules.kopeckThreshold,
        memory,
      })
      if (check.errors.length) {
        for (const e of check.errors) log('error', `${name}: ${e} Менеджер пропущен.`)
        continue
      }
      for (const n of check.notices) log(n.kind === 'repeatUnresolved' || n.kind === 'dateMissing1C' ? 'warn' : 'info', `${name}: ${n.text}`)
      log('info', `${name}: ${mf.name} + ${cf.name} — предложений ${check.proposals.length}, не включено заказов ${check.missing.length}.`)
      out.push({ manager, managerFile: { path: mf.path, name: mf.name }, headerRow: mg.headerRow, headers, check })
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
  const dir = copiesDir(s)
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
    if (Object.keys(edit.sections).length) {
      letters.push(
        renderLetter(s.letters, {
          id: `A-${p.manager.id}`,
          stage: 'A',
          managerName: name,
          firstName: p.manager.firstName,
          email: p.manager.email,
          reportDate: formatDate(s.reportDate),
          sections: edit.sections,
        }),
      )
    }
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

/** Файлы отчётов этапа B за дату отчёта. */
export const reportPaths = (s: Settings) => {
  const date = formatDate(s.reportDate)
  return [join(runDir(s), `ОБЩАЯ ДЗ ${date}.xlsx`), join(runDir(s), `ДЗ ${date}.xlsx`)]
}

/**
 * Сброс этапа B перед новой проверкой: отчёты строятся из копий, а копии сейчас перепишутся.
 * Открытый в Excel отчёт удалить нельзя — тогда проверка не начинается.
 */
export async function resetReports(s: Settings, log: Log) {
  if (!s.paths.resultsDir) return
  for (const p of reportPaths(s)) {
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

/** Этап B: ОБЩАЯ и ДЗ из исправленных копий (задачи 4–5) и письма о дате оплаты (план). */
export async function buildReports(s: Settings, log: Log): Promise<{ letters: Letter[]; files: string[] }> {
  const dir = copiesDir(s)
  await requireDirs([
    [s.paths.resultsDir, 'папка результатов'],
    [dir, 'папка исправленных копий (сначала выполните «Проверить файлы менеджеров»)'],
  ])
  for (const [p, what] of [
    [s.paths.templateGeneral, 'шаблон ОБЩАЯ'],
    [s.paths.templateDebt, 'шаблон ДЗ'],
  ] as const) {
    if (!p) throw new Error(`Не указан ${what} (вкладка «Конфиг»).`)
    if (!(await isFile(p))) throw new Error(`Не найден ${what}: ${p}`)
  }
  for (const c of ['USD', 'EUR', 'CNY'] as const) if (s.rates[c] === null) log('warn', `Курс ${c} не задан: формулы с ним дадут 0.`)
  log('info', `Сборка отчётов на ${formatDate(s.reportDate)} из ${dir}.`)

  const blocks: Block[] = []
  for (const manager of byLastName(s.managers)) {
    const name = managerFullName(manager)
    const f = await findBySurname(dir, manager.lastName, `${name}, исправленная копия`)
    if (!f.ok) {
      log('warn', `${f.error} Менеджер не попадёт в отчёты.`)
      continue
    }
    try {
      const grid = await readGrid(f.path, MANAGER_COLUMNS)
      const headers = matchHeaders(grid.headers, MANAGER_COLUMNS, [])
      if (headers.missing.length) {
        log('error', `${name}: в копии нет колонок ${headers.missing.map((d) => `«${d.title}»`).join(', ')}. Менеджер пропущен.`)
        continue
      }
      for (const p of headers.proposals) log('warn', `${name}: колонка «${p.from}» принята за «${p.to}».`)
      const rows = managerRows(grid, headers)
      const bad = rows.filter((r) => r.currency === null)
      for (const r of bad) log('error', `${name}: заказ ${r.number} — неизвестная валюта «${r.currencyRaw}». Строка не попала в отчёты, исправьте копию.`)
      blocks.push({ managerName: name, manualPay1C: manager.manualPay1C, rows: rows.filter((r) => r.currency !== null) })
      log('info', `${name}: заказов ${rows.length - bad.length}.`)
    } catch (err) {
      log('error', `${name}: не удалось прочитать копию: ${(err as Error).message}`)
    }
  }

  const date = formatDate(s.reportDate)
  const [generalPath, debtPath] = reportPaths(s) as [string, string]
  const general = planSheet(blocks, GENERAL)
  await writeReport({
    template: s.paths.templateGeneral,
    dest: generalPath,
    layout: GENERAL,
    sheet: general,
    customers: planCustomers(blocks, GENERAL, general),
    rates: s.rates,
    reportDate: s.reportDate,
    fills: s.rules.currencyFill,
  })
  log('done', `Сохранён ${generalPath}.`)

  const dz = debtBlocks(blocks, s.reportDate)
  const debt = planSheet(dz, DEBT)
  await writeReport({
    template: s.paths.templateDebt,
    dest: debtPath,
    layout: DEBT,
    sheet: debt,
    customers: planCustomers(dz, DEBT, debt),
    rates: s.rates,
    reportDate: s.reportDate,
    fills: s.rules.currencyFill,
  })
  log('done', `Сохранён ${debtPath}. Заказов в ДЗ: ${dz.reduce((n, b) => n + b.rows.length, 0)}.`)

  const letters: Letter[] = []
  for (const b of dz) {
    for (const r of b.rows) if (r.plan.kind !== 'date') log('warn', `${b.managerName}: заказ ${r.number} — дата оплаты (план) ${r.plan.kind === 'text' ? `«${r.plan.text}»` : 'не указана'}.`)
    const noPay1C = b.rows.filter((r) => r.pay1C === null)
    for (const r of noPay1C) log('warn', `${b.managerName}: заказ ${r.number} — нет «Даты платежа (1С)». Строка оставлена в ДЗ, уточните дату у менеджера (раздел в письме).`)
    const plan = b.rows.filter((r) => needsNewPlan(r, s.reportDate))
    if (!plan.length && !noPay1C.length) continue
    if (b.manualPay1C) {
      log('warn', `${b.managerName}: проверьте «Дату оплаты (1С)» вручную у заказов: ${b.rows.map((r) => r.number).join(', ')}.`)
    }
    const manager = s.managers.find((m) => managerFullName(m) === b.managerName)!
    letters.push(
      renderLetter(s.letters, {
        id: `B-${manager.id}`,
        stage: 'B',
        managerName: b.managerName,
        firstName: manager.firstName,
        email: manager.email,
        reportDate: date,
        sections: { plan: planSection(plan), pay1C: pay1CSection(noPay1C) },
      }),
    )
  }
  log('done', `Этап B завершён. Писем менеджерам: ${letters.length}.`)
  return { letters, files: [generalPath, debtPath] }
}
