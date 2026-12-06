import type { SectionRows } from './letters'
import type { Block, PlannedRow, ReportRow } from './report'
import { DEBT, GENERAL, planCustomers, planSheet } from './report'
import type { ManagerRow } from './rows'
import type { IsoDate, Manager } from './types'
import { managerFullName } from './types'
import { formatDate, formatMoney } from './values'

/** Заказы исправленной копии одного менеджера. */
export interface ManagerCopy {
  manager: Manager
  rows: ManagerRow[]
}

/** Сообщение этапа для лога. */
export interface Diagnostic {
  level: 'info' | 'warn' | 'error'
  text: string
}

/** Оба листа одного отчёта: «Дебиторка…» и «ЗАКАЗЧИКИ ИТОГО ДЗ». */
export interface ReportPlan {
  sheet: PlannedRow[]
  customers: PlannedRow[]
}

export interface StageBPlan {
  general: ReportPlan
  debt: ReportPlan & { orders: number }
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
    debt: { sheet: debt, customers: planCustomers(dz, DEBT, debt), orders: dz.reduce((n, b) => n + b.rows.length, 0) },
    letters,
    diagnostics,
  }
}
