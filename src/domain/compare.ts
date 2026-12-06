import { evaluateBook, isFormula } from './formula'
import type { Layout } from './report'
import { CUSTOMERS } from './report'
import type { BookCell, BookSheet, CellValue, Diagnostic } from './types'
import { colNum, date, formatNumber, num, orderKey, text } from './values'

/**
 * Сверка отчёта приложения с отчётом, который клиент собрал вручную.
 * Строки связываются по ключу: на первом листе — Менеджер, № заказа, Заказчик, Валюта,
 * на остальных — Менеджер и Заказчик. Одинаковые ключи связываются по порядку появления.
 * У связанных строк сравниваются значения всех ячеек; строка без пары отмечается целиком.
 * Различие в ячейке, где формула в обоих файлах, — пересчёт: его вызвали различия в других ячейках.
 */

/**
 * Колонки листа (с 1): ключ строки и числовые колонки (суммы). Текст в числовой колонке приводится к числу, «1 692 336,11» = 1692336,11.
 */
interface SheetCols {
  key: number[]
  numeric: Set<number>
}

/** Первый лист — по раскладке своего отчёта (ОБЩАЯ или ДЗ). */
const orderCols = (L: Layout): SheetCols => ({ key: [L.manager, L.number, L.customer, L.currency].map(colNum), numeric: new Set([L.invoice, L.paid, L.debt, L.rub].map(colNum)) })
/** Лист «ЗАКАЗЧИКИ ИТОГО ДЗ»: Менеджер и Заказчик. */
const CUSTOMER_COLS: SheetCols = { key: [CUSTOMERS.manager, CUSTOMERS.customer].map(colNum), numeric: new Set([CUSTOMERS.paid, CUSTOMERS.debt].map(colNum)) }

/** Разница сумм меньше полкопейки — не различие. */
const MONEY_EPS = 0.005

export interface CellDiff {
  /** Номер колонки (с 1). */
  col: number
  app: CellValue
  manual: CellValue
  /** В обоих файлах в ячейке формула: значение пересчитано из других ячеек, это не правка. */
  computed: boolean
}

/** Строка с различиями. Нет пары — appRow или manualRow равен null, cells пуст. */
export interface RowDiff {
  appRow: number | null
  manualRow: number | null
  /** Ключевые ячейки строки для экрана: «Иванов Иван · А-1 · Альфа · руб.». */
  label: string
  cells: CellDiff[]
}

export interface SheetCompare {
  name: string
  /** Заголовки колонок: первая непустая строка листа приложения. */
  headers: string[]
  /** Непустых строк на листе, включая шапку. */
  appRows: number
  manualRows: number
  rows: RowDiff[]
}

/** Ячейки, которые надо покрасить в копии: лист (с 0), строка и колонки (с 1). */
export interface Mark {
  sheet: number
  row: number
  cols: number[]
}

export interface BookCompare {
  sheets: SheetCompare[]
  /** Листы, которых нет в одной из книг: сверяются только листы с одинаковым номером. */
  notes: string[]
  marks: { app: Mark[]; manual: Mark[] }
}

const isEmpty = (v: CellValue) => text(v) === ''

/**
 * Число ячейки для сравнения: пусто = 0. В числовой колонке текст приводится к числу («1 692 336,11»).
 * В остальных колонках текст остаётся текстом: «1000» = 1000 по записи, но «00123» ≠ 123, как в ключе строки.
 */
const asNumber = (v: CellValue, numeric: boolean) => (isEmpty(v) ? 0 : typeof v === 'number' ? v : numeric ? num(v) : null)

/**
 * Значения совпадают: числа — с точностью до полкопейки (пусто = 0), даты — по дню, текст — без лишних пробелов.
 * numeric — колонка сумм: число, записанное текстом, равно такому же числу.
 */
export function sameValue(a: CellValue, b: CellValue, numeric = false): boolean {
  if (isEmpty(a) && isEmpty(b)) return true
  const na = asNumber(a, numeric)
  const nb = asNumber(b, numeric)
  if (na !== null && nb !== null) return Math.abs(na - nb) < MONEY_EPS
  const da = date(a)
  const db = date(b)
  if (da !== null || db !== null) return da === db
  return text(a).replace(/\s+/g, ' ') === text(b).replace(/\s+/g, ' ')
}

/** Значение ячейки для экрана: дата «05.12.2026», число «1 692 336,11», пусто — «—». */
export function showValue(v: CellValue): string {
  if (typeof v === 'number') return formatNumber(v)
  return isEmpty(v) ? '—' : text(v)
}

interface Line {
  row: number
  cells: CellValue[]
  /** Ячейки как в файле: по ним видно, где формула. */
  raw: BookCell[]
}

/** Непустые строки листа: значения после вычисления формул и ячейки как в файле. */
const lines = (values: CellValue[][] | undefined, sheet: BookSheet): Line[] => {
  const out: Line[] = []
  values?.forEach((cells, i) => {
    if (cells.some((c) => !isEmpty(c))) out.push({ row: i + 1, cells, raw: sheet.cells[i] ?? [] })
  })
  return out
}

const range = (n: number) => Array.from({ length: n }, (_, i) => i + 1)

function compareSheet(name: string, sheet: number, cols: SheetCols, app: Line[], manual: Line[], marks: BookCompare['marks']): SheetCompare {
  const { key: keyCols, numeric } = cols
  const keyCells = (l: Line) => keyCols.map((c) => l.cells[c - 1] ?? null)
  const key = (l: Line) => keyCells(l).map(orderKey).join('\u0000')
  const label = (l: Line) => keyCells(l).filter((c) => !isEmpty(c)).map(showValue).join(' · ') || '(без ключа)'
  const width = (l: Line) => l.cells.reduce<number>((w, c, i) => (isEmpty(c) ? w : i + 1), 0)
  // Строка без пары красится целиком: до последней заполненной колонки своего листа.
  const fullRow = (lines: Line[]) => range(Math.max(0, ...lines.map(width)))
  const appRow = fullRow(app)
  const manualRow = fullRow(manual)

  // Ручные строки по ключу, по порядку: каждая строка приложения берёт первую свободную.
  const queue = new Map<string, Line[]>()
  for (const l of manual) {
    const k = key(l)
    const same = queue.get(k)
    if (same) same.push(l)
    else queue.set(k, [l])
  }

  const rows: RowDiff[] = []
  for (const a of app) {
    const m = queue.get(key(a))?.shift()
    if (!m) {
      rows.push({ appRow: a.row, manualRow: null, label: label(a), cells: [] })
      marks.app.push({ sheet, row: a.row, cols: appRow })
      continue
    }
    const cells: CellDiff[] = []
    for (let col = 1; col <= Math.max(a.cells.length, m.cells.length); col++) {
      const av = a.cells[col - 1] ?? null
      const mv = m.cells[col - 1] ?? null
      if (!sameValue(av, mv, numeric.has(col))) cells.push({ col, app: av, manual: mv, computed: isFormula(a.raw[col - 1]) && isFormula(m.raw[col - 1]) })
    }
    if (!cells.length) continue
    rows.push({ appRow: a.row, manualRow: m.row, label: label(a), cells })
    const cols = cells.map((c) => c.col)
    marks.app.push({ sheet, row: a.row, cols })
    marks.manual.push({ sheet, row: m.row, cols })
  }
  for (const m of [...queue.values()].flat().sort((x, y) => x.row - y.row)) {
    rows.push({ appRow: null, manualRow: m.row, label: label(m), cells: [] })
    marks.manual.push({ sheet, row: m.row, cols: manualRow })
  }
  return { name, headers: (app[0]?.cells ?? []).map(text), appRows: app.length, manualRows: manual.length, rows }
}

/** Сверяет книги лист за листом (по номеру листа). layout — раскладка первого листа отчёта. Формулы без сохранённых результатов вычисляются. */
export function compareBooks(app: BookSheet[], manual: BookSheet[], layout: Layout): BookCompare {
  const av = evaluateBook(app)
  const mv = evaluateBook(manual)
  const marks: BookCompare['marks'] = { app: [], manual: [] }
  const sheets: SheetCompare[] = []
  const notes: string[] = []
  for (let i = 0; i < Math.max(app.length, manual.length); i++) {
    const a = app[i]
    const m = manual[i]
    if (!a || !m) {
      const only = (a ?? m)!
      if (lines((a ? av : mv)[i], only).length) notes.push(`Лист «${only.name}» есть только в ${a ? 'отчёте приложения' : 'вашем файле'}: он не сверяется.`)
      continue
    }
    sheets.push(compareSheet(a.name, i, i === 0 ? orderCols(layout) : CUSTOMER_COLS, lines(av[i], a), lines(mv[i], m), marks))
  }
  return { sheets, notes, marks }
}

/** Различия без пересчёта формул: строки, где остался только пересчёт, убраны. Строки без пары остаются. */
export const withoutComputed = (rows: RowDiff[]): RowDiff[] =>
  rows.flatMap((r) => {
    const cells = r.cells.filter((c) => !c.computed)
    return cells.length || !r.cells.length ? [{ ...r, cells }] : []
  })

/** Счётчики сверки: различные ячейки (из них пересчёт формул), строки только у приложения, строки только в ручном файле. */
export function compareSummary(sheets: SheetCompare[]) {
  const rows = sheets.flatMap((s) => s.rows)
  const cells = rows.flatMap((row) => row.cells)
  return {
    cells: cells.length,
    computed: cells.filter((c) => c.computed).length,
    onlyApp: rows.filter((row) => row.manualRow === null).length,
    onlyManual: rows.filter((row) => row.appRow === null).length,
  }
}

/** Сообщения лога по сверке одного отчёта (title — «ОБЩАЯ» или «ДЗ»). */
export function compareLog(title: string, r: BookCompare): Diagnostic[] {
  const n = compareSummary(r.sheets)
  const head: Diagnostic =
    n.cells || n.onlyApp || n.onlyManual
      ? {
          level: 'warn',
          text: `Сверка ${title}: различий в ячейках ${n.cells}${n.computed ? ` (из них пересчёт формул ${n.computed})` : ''}, строк только у приложения ${n.onlyApp}, только в вашем файле ${n.onlyManual}.`,
        }
      : { level: 'info', text: `Сверка ${title}: различий нет.` }
  return [head, ...r.notes.map((note): Diagnostic => ({ level: 'warn', text: `Сверка ${title}: ${note}` }))]
}
