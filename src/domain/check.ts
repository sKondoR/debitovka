import type { ColumnProposal, HeaderMatch, ManagerKey } from './columns'
import { MANAGER_COLUMNS, ONEC_COLUMNS } from './columns'
import type { SectionRows } from './letters'
import type { ManagerTable, OneCRow, OneCTable } from './rows'
import type { IsoDate, Manager, Mapping } from './types'
import { managerFullName } from './types'
import { firmKey, formatDate, formatMoney } from './values'

/** Предложение на экране одобрения: у каждого флажок, по умолчанию включён. text — готовая строка для экрана. */
export type Proposal = { id: string; text: string } & (
  | { kind: 'column'; file: 'manager' | 'oneC'; key: string; index: number; from: string; to: string; required: boolean }
  | { kind: 'firm'; row: number; number: string; from: string; to: string }
  | { kind: 'paid'; row: number; number: string; customer: string; currency: string; invoice: number | null; payPct: number }
)

type NoticeKind = 'dateInserted' | 'dateReplaced' | 'dateMissing1C' | 'duplicate' | 'repeat' | 'repeatUnresolved' | 'remembered' | 'emptyNumber'

/** Уведомления, которые клиенту надо проверить самому: в логе и на экране одобрения они выделены. */
const WARN: NoticeKind[] = ['dateMissing1C', 'repeatUnresolved', 'dateReplaced', 'duplicate']

/** Уведомление клиенту без флажка: на экране одобрения и в логе с уровнем level. */
export interface Notice {
  kind: NoticeKind
  level: 'info' | 'warn'
  text: string
}

export interface GreyRow {
  number: string
  client: string
  inManagerFile: boolean
}

export interface DateFix {
  row: number
  date: IsoDate
  /** Ячейка была пустой: заказ идёт в письмо менеджеру. */
  wasEmpty: boolean
  number: string
  customer: string
}

export interface ManagerCheck {
  managerId: string
  managerName: string
  proposals: Proposal[]
  notices: Notice[]
  /** Ошибки, из-за которых менеджер пропускается. */
  errors: string[]
  dateFixes: DateFix[]
  /** Названия фирм, исправленные без вопроса: мелкие отличия и пары из памяти. */
  firmFixes: { row: number; to: string }[]
  /** Заголовки, исправленные по памяти: номер колонки (с 0) и эталонное название. */
  headerFixes: { index: number; to: string }[]
  missing: OneCRow[]
  dupes: { number: string; customer: string; count: number }[]
  grey: GreyRow[]
}

export interface CheckInput {
  manager: Manager
  managerTable: ManagerTable
  oneCTable: OneCTable
  kopeckThreshold: number
  memory: Mapping[]
}

const columnProposals = (prefix: string, file: 'manager' | 'oneC', m: HeaderMatch<string>, requiredKeys: Set<string>): Proposal[] =>
  m.proposals.map((p: ColumnProposal, i) => ({
    id: `${prefix}:col-${file}-${i}`,
    text: `${file === 'manager' ? 'Файл менеджера' : 'Выгрузка 1С'}: колонка «${p.from}» → «${p.to}»`,
    kind: 'column',
    file,
    key: p.key,
    index: p.index,
    from: p.from,
    to: p.to,
    required: requiredKeys.has(p.key),
  }))

/**
 * Этап A для одного менеджера: задачи 1–3, названия фирм, колонки, дубли (docs/SPEC.md, раздел 7).
 * Ничего не меняет — только находит, что исправить и о чём сообщить.
 */
export function checkManager(input: CheckInput): ManagerCheck {
  const { manager, kopeckThreshold, memory } = input
  const mt = input.managerTable
  const ct = input.oneCTable
  const id = manager.id
  const result: ManagerCheck = {
    managerId: id,
    managerName: managerFullName(manager),
    proposals: [],
    notices: [],
    errors: [],
    dateFixes: [],
    firmFixes: [],
    headerFixes: [],
    missing: [],
    dupes: [],
    grey: [],
  }
  const note = (kind: NoticeKind, text: string) => result.notices.push({ kind, level: WARN.includes(kind) ? 'warn' : 'info', text })

  for (const def of mt.headers.missing) result.errors.push(`В файле менеджера нет колонки «${def.title}».`)
  for (const def of ct.headers.missing) result.errors.push(`В выгрузке 1С нет колонки «${def.title}».`)
  if (result.errors.length) return result

  const required = (defs: { key: string; required: boolean }[]) => new Set(defs.filter((c) => c.required).map((c) => c.key))
  result.proposals.push(...columnProposals(id, 'manager', mt.headers, required(MANAGER_COLUMNS)))
  result.proposals.push(...columnProposals(id, 'oneC', ct.headers, required(ONEC_COLUMNS)))
  for (const r of mt.headers.remembered) {
    result.headerFixes.push({ index: r.index, to: r.to })
    note('remembered', `Колонка «${r.from}» → «${r.to}» (из памяти).`)
  }
  for (const r of ct.headers.remembered) note('remembered', `Колонка 1С «${r.from}» → «${r.to}» (из памяти).`)

  // Серые строки 1С закрыты бухгалтерией: во всех задачах их как будто нет.
  const managerKeys = new Map<string, number>()
  for (const r of mt.rows) managerKeys.set(r.key, (managerKeys.get(r.key) ?? 0) + 1)
  const grey = ct.rows.filter((r) => r.grey)
  result.grey = grey.map((r) => ({ number: r.number, client: r.client, inManagerFile: r.key !== '' && managerKeys.has(r.key) }))
  const live = ct.rows.filter((r) => !r.grey)

  const emptyNumber = live.filter((r) => r.key === '').length
  if (emptyNumber) note('emptyNumber', `В выгрузке 1С ${emptyNumber} строк без номера заказа: они не проверяются.`)

  const byKey = new Map<string, OneCRow[]>()
  for (const r of live) if (r.key) byKey.set(r.key, [...(byKey.get(r.key) ?? []), r])

  let n = 0
  const pid = (kind: string) => `${id}:${kind}-${n++}`

  for (const [key, count] of managerKeys) {
    if (count < 2) continue
    const first = mt.rows.find((r) => r.key === key)!
    result.dupes.push({ number: first.number, customer: first.customer, count })
    note('duplicate', `Номер ${first.number} повторяется в файле менеджера ${count} раз.`)
  }

  for (const mr of mt.rows) {
    const group = byKey.get(mr.key) ?? []
    if (group.length === 0) continue

    // Повтор номера в 1С: нужная строка — та, у которой сумма равна сумме счета менеджера.
    let selected: OneCRow | null = group[0]!
    if (group.length > 1) {
      const sums = group.map((g) => formatMoney(g.sum)).join('; ')
      const fit = group.filter((g) => g.sum !== null && mr.invoice !== null && Math.abs(g.sum - mr.invoice) < kopeckThreshold)
      if (fit.length === 1) {
        selected = fit[0]!
        note('repeat', `Заказ ${mr.number} (${mr.customer}): в 1С ${group.length} строк с суммами ${sums}. Выбрана строка с суммой ${formatMoney(selected.sum)}. Остальные проверьте сами.`)
      } else {
        selected = null
        note('repeatUnresolved', `Заказ ${mr.number} (${mr.customer}): в 1С ${group.length} строк с суммами ${sums}, сумма счета менеджера ${formatMoney(mr.invoice)}. Строку выбрать нельзя: задачи 1 и 2 для заказа не выполнены, проверьте сами.`)
      }
    }

    // Название фирмы: мелкие отличия — молча, остальные — на одобрение или из памяти.
    const oneCName = (selected ?? group[0]!).client
    if (oneCName && mr.customer !== oneCName) {
      const fromMemory = memory.some((m) => m.kind === 'firm' && m.from === mr.customer && m.to === oneCName)
      if (firmKey(mr.customer) === firmKey(oneCName) || fromMemory) {
        result.firmFixes.push({ row: mr.row, to: oneCName })
        if (fromMemory) note('remembered', `Фирма «${mr.customer}» → «${oneCName}» (из памяти).`)
      } else {
        result.proposals.push({ id: pid('firm'), text: `Заказ ${mr.number}: «${mr.customer}» → «${oneCName}»`, kind: 'firm', row: mr.row, number: mr.number, from: mr.customer, to: oneCName })
      }
    }

    if (!selected) continue

    // Задача 1: заказ оплачен полностью — его не должно быть в отчёте менеджера.
    if (selected.payPct !== null && selected.payPct >= 100) {
      result.proposals.push({
        id: pid('paid'),
        text: `Заказ ${mr.number}, ${mr.customer}: ${formatMoney(mr.invoice)} ${mr.currencyRaw}, оплачено в 1С ${selected.payPct}%`,
        kind: 'paid',
        row: mr.row,
        number: mr.number,
        customer: mr.customer,
        currency: mr.currencyRaw,
        invoice: mr.invoice,
        payPct: selected.payPct,
      })
    }

    // Задача 2: у отгруженного заказа дата последней реализации — из 1С.
    if (selected.shipPct !== null && selected.shipPct >= 100) {
      if (!selected.shipDate) {
        note('dateMissing1C', `Заказ ${mr.number}: отгружен, но в 1С нет даты отгрузки.`)
      } else if (mr.shipDate !== selected.shipDate) {
        const wasEmpty = mr.shipDate === null
        result.dateFixes.push({ row: mr.row, date: selected.shipDate, wasEmpty, number: mr.number, customer: mr.customer })
        if (wasEmpty) note('dateInserted', `Заказ ${mr.number}: дата реализации ${formatDate(selected.shipDate)} вставлена из 1С.`)
        else note('dateReplaced', `Заказ ${mr.number}: дата реализации ${formatDate(mr.shipDate!)} заменена на ${formatDate(selected.shipDate)} из 1С.`)
      }
    }
  }

  // Задача 3: в 1С отгружено и не оплачено, а у менеджера заказа нет.
  result.missing = live.filter(
    (r) =>
      r.key !== '' &&
      r.placed &&
      !r.reserve &&
      !r.samples &&
      r.shipPct !== null &&
      r.shipPct >= 100 &&
      r.payPct !== null &&
      r.payPct < 100 &&
      !managerKeys.has(r.key) &&
      r.debt !== null &&
      r.debt >= kopeckThreshold,
  )

  return result
}

/** Правки копии файла менеджера и разделы письма после решений клиента. */
export interface ManagerEdit {
  skip: string | null
  deleteRows: number[]
  /** Ячейки: строка листа, колонка (с 0), значение. */
  cells: { row: number; col: number; value: string | IsoDate; isDate: boolean }[]
  headers: { index: number; to: string }[]
  sections: SectionRows
  log: string[]
  remember: Mapping[]
}

/** Применяет решения клиента: какие предложения одобрены (по id). */
export function planEdit(check: ManagerCheck, approved: Set<string>, headers: HeaderMatch<ManagerKey>): ManagerEdit {
  const edit: ManagerEdit = { skip: null, deleteRows: [], cells: [], headers: [...check.headerFixes], sections: {}, log: [], remember: [] }
  const name = check.managerName

  for (const p of check.proposals) {
    if (p.kind !== 'column') continue
    const fileLabel = p.file === 'manager' ? 'файла менеджера' : 'выгрузки 1С'
    if (approved.has(p.id)) {
      if (p.file === 'manager') edit.headers.push({ index: p.index, to: p.to })
      edit.remember.push({ kind: 'column', from: p.from, to: p.to })
    } else if (p.required) {
      edit.skip = `${name}: колонка «${p.from}» ${fileLabel} не сопоставлена с «${p.to}». Менеджер пропущен.`
      return edit
    }
  }

  const paid = check.proposals.filter((p) => p.kind === 'paid')
  for (const p of paid) {
    if (approved.has(p.id)) edit.deleteRows.push(p.row)
    else edit.log.push(`${name}: оплаченный заказ ${p.number} оставлен по решению клиента.`)
  }
  const deleted = new Set(edit.deleteRows)
  const approvedPaid = paid.filter((p) => approved.has(p.id))
  if (approvedPaid.length) {
    edit.sections.paid = approvedPaid.map((p) => [p.number, p.customer, p.currency, formatMoney(p.invoice), String(p.payPct)])
  }

  const customerCol = headers.index.customer!
  for (const p of check.proposals) {
    if (p.kind !== 'firm' || deleted.has(p.row)) continue
    if (approved.has(p.id)) {
      edit.cells.push({ row: p.row, col: customerCol, value: p.to, isDate: false })
      edit.remember.push({ kind: 'firm', from: p.from, to: p.to })
    } else {
      edit.log.push(`${name}: название «${p.from}» оставлено по решению клиента (в 1С «${p.to}»).`)
    }
  }
  for (const f of check.firmFixes) if (!deleted.has(f.row)) edit.cells.push({ row: f.row, col: customerCol, value: f.to, isDate: false })

  const shipCol = headers.index.shipDate!
  const fixes = check.dateFixes.filter((f) => !deleted.has(f.row))
  for (const f of fixes) edit.cells.push({ row: f.row, col: shipCol, value: f.date, isDate: true })
  const inserted = fixes.filter((f) => f.wasEmpty)
  if (inserted.length) {
    edit.sections.shipDate = inserted.map((f) => [f.number, f.customer, formatDate(f.date)])
  }

  if (check.missing.length) {
    edit.sections.missing = check.missing.map((r) => [r.number, r.client, r.currencyRaw, formatMoney(r.sum), formatMoney(r.debt), String(r.payPct ?? ''), String(r.shipPct ?? '')])
  }
  if (check.dupes.length) {
    edit.sections.dupes = check.dupes.map((d) => [d.number, d.customer, String(d.count)])
  }
  return edit
}
