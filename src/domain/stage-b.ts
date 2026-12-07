import type { Folder } from './files'
import { matchFile } from './files'
import type { SectionRows } from './letters'
import type { Block, PlannedRow, ReportRow } from './report'
import { DEBT, GENERAL, planCustomers, planSheet } from './report'
import type { ManagerRow, ManagerTable } from './rows'
import { byLastName, missingRates } from './settings'
import type { Diagnostic, IsoDate, Manager, Rates } from './types'
import { managerFullName } from './types'
import { formatDate, formatMoney } from './values'

/** Заказы исправленной копии одного менеджера. */
export interface ManagerCopy {
  manager: Manager
  rows: ManagerRow[]
}

/** Этап B: исправленная копия каждого менеджера, менеджеры по алфавиту фамилий. Копии нет — менеджер не попадёт в отчёты. */
export function findCopies(managers: Manager[], folder: Folder): { found: { manager: Manager; file: string }[]; diagnostics: Diagnostic[] } {
  const found: { manager: Manager; file: string }[] = []
  const diagnostics: Diagnostic[] = []
  for (const manager of byLastName(managers)) {
    const f = matchFile(folder, manager.lastName, `${managerFullName(manager)}, исправленная копия`)
    if (f.ok) found.push({ manager, file: f.name })
    else diagnostics.push({ level: f.level, text: `${f.error} Менеджер не попадёт в отчёты.` })
  }
  return { found, diagnostics }
}

/**
 * После одобрения: менеджеры, у которых новая копия не записана (файл не прочитан, менеджер пропущен), а старая осталась.
 * Папка копий одна на все проверки, поэтому старая копия молча попала бы в отчёты — предупреждение.
 */
export const staleCopies = (found: { manager: Manager }[], written: Set<string>): Diagnostic[] =>
  found
    .filter((f) => !written.has(f.manager.id))
    .map((f) => ({ level: 'warn', text: `${managerFullName(f.manager)}: новая копия не записана, осталась копия от прошлой проверки. Она попадёт в отчёты. Если она устарела, исправьте причину и проверьте файлы заново.` }))

/** Курсы перед сборкой отчётов: пустой курс — предупреждение. */
export const ratesLog = (rates: Rates): Diagnostic[] => missingRates(rates).map((c) => ({ level: 'warn', text: `Курс ${c} не задан: формулы с ним дадут 0.` }))

/** Таблица исправленной копии → заказы для отчётов. Нет обязательных колонок — менеджер пропущен; похожие названия — предупреждение. */
export function copyFromTable(manager: Manager, table: ManagerTable): { copy: ManagerCopy | null; diagnostics: Diagnostic[] } {
  const name = managerFullName(manager)
  if (table.headers.missing.length) {
    const cols = table.headers.missing.map((d) => `«${d.title}»`).join(', ')
    return { copy: null, diagnostics: [{ level: 'error', text: `${name}: в копии нет колонок ${cols}. Менеджер пропущен.` }] }
  }
  return {
    copy: { manager, rows: table.rows },
    diagnostics: table.headers.proposals.map((p) => ({ level: 'warn', text: `${name}: колонка «${p.from}» принята за «${p.to}».` })),
  }
}

/** Оба листа одного отчёта: «Дебиторка…» и «ЗАКАЗЧИКИ ИТОГО ДЗ». */
export interface ReportPlan {
  sheet: PlannedRow[]
  customers: PlannedRow[]
}

export interface StageBPlan {
  general: ReportPlan
  debt: ReportPlan
  /** Письма о дате оплаты: только менеджерам, у которых есть что спросить. */
  letters: { manager: Manager; sections: SectionRows }[]
  diagnostics: Diagnostic[]
}

/**
 * Отбор строк ДЗ: отгружено (есть дата реализации) и «Дата платежа (1С)» не позже даты отчёта.
 * Пустая «Дата платежа (1С)» — строка остаётся с предупреждением: клиент уточняет дату у менеджера.
 * «Дата оплаты (план)» на отбор не влияет. Внутри блока — по дате реализации, от старых к новым.
 */
function debtBlocks(blocks: Block[], reportDate: IsoDate): Block[] {
  return blocks
    .map((b) => ({
      ...b,
      rows: b.rows
        .filter((r) => r.shipDate !== null && (r.pay1C === null || r.pay1C <= reportDate))
        .sort((a, b2) => a.shipDate!.localeCompare(b2.shipDate!)),
    }))
    .filter((b) => b.rows.length > 0)
}

/** Дата оплаты (план) пустая, текстом или уже прошла на дату отчёта: у менеджера нужна новая. */
const needsNewPlan = (r: ManagerRow, reportDate: IsoDate) => r.plan.kind !== 'date' || r.plan.date <= reportDate

const debtText = (r: ManagerRow) => formatMoney(r.invoice !== null && r.paid !== null ? r.invoice - r.paid : r.invoice)
const shipText = (r: ManagerRow) => (r.shipDate ? formatDate(r.shipDate) : '—')
const planText = (r: ManagerRow) => (r.plan.kind === 'date' ? formatDate(r.plan.date) : r.plan.kind === 'text' ? r.plan.text : 'нет')

/**
 * Этап B без файлов (задачи 4–5): ОБЩАЯ и ДЗ, письма о дате оплаты и сообщения для лога.
 * Копии идут в порядке блоков отчёта. Строки с неизвестной валютой в отчёты не попадают.
 */
export function planStageB(copies: ManagerCopy[], reportDate: IsoDate): StageBPlan {
  const diagnostics: Diagnostic[] = []
  const blocks: Block[] = copies.map(({ manager, rows }) => {
    const name = managerFullName(manager)
    const known = rows.filter((r): r is ReportRow => r.currency !== null)
    for (const r of rows) {
      if (r.currency === null) diagnostics.push({ level: 'error', text: `${name}: заказ ${r.number} — неизвестная валюта «${r.currencyRaw}». Строка не попала в отчёты, исправьте копию.` })
    }
    diagnostics.push({ level: 'info', text: `${name}: заказов ${known.length}.` })
    return { manager, rows: known }
  })

  const general = planSheet(blocks, GENERAL)
  const dz = debtBlocks(blocks, reportDate)
  const debt = planSheet(dz, DEBT)

  const letters: StageBPlan['letters'] = []
  for (const b of dz) {
    const name = managerFullName(b.manager)
    for (const r of b.rows) if (r.plan.kind !== 'date') diagnostics.push({ level: 'warn', text: `${name}: заказ ${r.number} — дата оплаты (план) ${r.plan.kind === 'text' ? `«${r.plan.text}»` : 'не указана'}.` })
    const noPay1C = b.rows.filter((r) => r.pay1C === null)
    for (const r of noPay1C) diagnostics.push({ level: 'warn', text: `${name}: заказ ${r.number} — нет «Даты платежа (1С)». Строка оставлена в ДЗ, уточните дату у менеджера (раздел в письме).` })
    const plan = b.rows.filter((r) => needsNewPlan(r, reportDate))
    if (!plan.length && !noPay1C.length) continue
    if (b.manager.manualPay1C) {
      diagnostics.push({ level: 'warn', text: `${name}: проверьте «Дату оплаты (1С)» вручную у заказов: ${b.rows.map((r) => r.number).join(', ')}.` })
    }
    letters.push({
      manager: b.manager,
      sections: {
        plan: plan.map((r) => [r.number, r.customer, r.currencyRaw, debtText(r), shipText(r), planText(r)]),
        pay1C: noPay1C.map((r) => [r.number, r.customer, r.currencyRaw, debtText(r), shipText(r)]),
      },
    })
  }

  return {
    general: { sheet: general, customers: planCustomers(blocks, GENERAL, general) },
    debt: { sheet: debt, customers: planCustomers(dz, DEBT, debt) },
    letters,
    diagnostics,
  }
}
