import { evaluateBook } from './formula'
import type { BookSheet, CellValue, Diagnostic } from './types'
import { date, num, orderKey, text } from './values'

/**
 * Сверка отчёта приложения с отчётом, который клиент собрал вручную.
 * Строки связываются по ключу: на первом листе — Менеджер, № заказа, Заказчик, Валюта (A–D),
 * на остальных — Менеджер и Заказчик (A–B). Одинаковые ключи связываются по порядку появления.
 * У связанных строк сравниваются значения всех ячеек; строка без пары отмечается целиком.
 */

/** Сколько первых колонок образуют ключ строки: первый лист, остальные листы. */
const KEY_COLUMNS = { first: 4, other: 2 }

/** Разница сумм меньше полкопейки — не различие. */
const MONEY_EPS = 0.005

export interface CellDiff {
  /** Номер колонки (с 1). */
  col: number
  app: CellValue
  manual: CellValue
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

/** Значения совпадают: числа — с точностью до полкопейки (пусто = 0), даты — по дню, текст — без лишних пробелов. */
export function sameValue(a: CellValue, b: CellValue): boolean {
  const na = isEmpty(a) ? 0 : num(a)
  const nb = isEmpty(b) ? 0 : num(b)
  if (na !== null && nb !== null && !(isEmpty(a) && isEmpty(b))) return Math.abs(na - nb) < MONEY_EPS
  const da = date(a)
  const db = date(b)
  if (da !== null || db !== null) return da === db
  return text(a).replace(/\s+/g, ' ') === text(b).replace(/\s+/g, ' ')
}

/** Значение ячейки для экрана: дата «05.12.2026», число «1 692 336,11», пусто — «—». */
export function showValue(v: CellValue): string {
  if (typeof v === 'number') return v.toLocaleString('ru-RU', { maximumFractionDigits: 4 })
  return isEmpty(v) ? '—' : text(v)
}

/** Буква колонки: 1 → A, 28 → AB. */
export function colLetter(col: number): string {
  let s = ''
  for (let n = col; n > 0; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + ((n - 1) % 26)) + s
  return s
}

interface Line {
  row: number
  cells: CellValue[]
}

const lines = (values: CellValue[][] | undefined): Line[] => {
  const out: Line[] = []
  values?.forEach((cells, i) => {
    if (cells.some((c) => !isEmpty(c))) out.push({ row: i + 1, cells })
  })
  return out
}

const range = (n: number) => Array.from({ length: n }, (_, i) => i + 1)

function compareSheet(name: string, sheet: number, app: Line[], manual: Line[], marks: BookCompare['marks']): SheetCompare {
  const keyCols = sheet === 0 ? KEY_COLUMNS.first : KEY_COLUMNS.other
  const keyCells = (l: Line) => l.cells.slice(0, keyCols)
  const key = (l: Line) => range(keyCols).map((c) => orderKey(l.cells[c - 1] ?? null)).join('\u0000')
  const label = (l: Line) => keyCells(l).filter((c) => !isEmpty(c)).map(showValue).join(' · ') || '(без ключа)'
  const width = (l: Line) => l.cells.reduce<number>((w, c, i) => (isEmpty(c) ? w : i + 1), 0)

  // Ручные строки по ключу, по порядку: каждая строка приложения берёт первую свободную.
  const queue = new Map<string, Line[]>()
  for (const l of manual) queue.set(key(l), [...(queue.get(key(l)) ?? []), l])

  const rows: RowDiff[] = []
  for (const a of app) {
    const m = queue.get(key(a))?.shift()
    if (!m) {
      rows.push({ appRow: a.row, manualRow: null, label: label(a), cells: [] })
      marks.app.push({ sheet, row: a.row, cols: range(width(a)) })
      continue
    }
    const cells: CellDiff[] = []
    for (const col of range(Math.max(a.cells.length, m.cells.length))) {
      const av = a.cells[col - 1] ?? null
      const mv = m.cells[col - 1] ?? null
      if (!sameValue(av, mv)) cells.push({ col, app: av, manual: mv })
    }
    if (!cells.length) continue
    rows.push({ appRow: a.row, manualRow: m.row, label: label(a), cells })
    const cols = cells.map((c) => c.col)
    marks.app.push({ sheet, row: a.row, cols })
    marks.manual.push({ sheet, row: m.row, cols })
  }
  for (const m of [...queue.values()].flat().sort((x, y) => x.row - y.row)) {
    rows.push({ appRow: null, manualRow: m.row, label: label(m), cells: [] })
    marks.manual.push({ sheet, row: m.row, cols: range(width(m)) })
  }
  return { name, headers: (app[0]?.cells ?? []).map(text), appRows: app.length, manualRows: manual.length, rows }
}

/** Сверяет книги лист за листом (по номеру листа). Формулы без сохранённых результатов вычисляются. */
export function compareBooks(app: BookSheet[], manual: BookSheet[]): BookCompare {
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
      if (lines((a ? av : mv)[i]).length) notes.push(`Лист «${only.name}» есть только в ${a ? 'отчёте приложения' : 'вашем файле'}: он не сверяется.`)
      continue
    }
    sheets.push(compareSheet(a.name, i, lines(av[i]), lines(mv[i]), marks))
  }
  return { sheets, notes, marks }
}

/** Счётчики сверки: различные ячейки, строки только у приложения, строки только в ручном файле. */
export function compareSummary(sheets: SheetCompare[]) {
  const rows = sheets.flatMap((s) => s.rows)
  return {
    cells: rows.reduce((n, row) => n + row.cells.length, 0),
    onlyApp: rows.filter((row) => row.manualRow === null).length,
    onlyManual: rows.filter((row) => row.appRow === null).length,
  }
}

/** Сообщения лога по сверке одного отчёта (title — «ОБЩАЯ» или «ДЗ»). */
export function compareLog(title: string, r: BookCompare): Diagnostic[] {
  const n = compareSummary(r.sheets)
  const same = !n.cells && !n.onlyApp && !n.onlyManual
  return [
    {
      level: same ? 'info' : 'warn',
      text: same ? `Сверка ${title}: различий нет.` : `Сверка ${title}: различий в ячейках ${n.cells}, строк только у приложения ${n.onlyApp}, только в вашем файле ${n.onlyManual}.`,
    },
    ...r.notes.map((note): Diagnostic => ({ level: 'warn', text: `Сверка ${title}: ${note}` })),
  ]
}
