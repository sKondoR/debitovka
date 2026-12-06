import ExcelJS from 'exceljs'
import type { ManagerEdit } from '../domain/check'
import type { Mark } from '../domain/compare'
import type { Cell, Layout, PlannedRow } from '../domain/report'
import type { BookCell, BookSheet, CellValue, Currency, GridRow, IsoDate, Rates } from '../domain/types'
import { colLetter, colNum, excelDate, formatDate } from '../domain/values'

const MONEY = '#,##0.00'
const DATE = 'dd.mm.yyyy'

/** Значение ячейки exceljs → значение для domain: формула → результат, форматированный текст → текст. */
function plain(v: ExcelJS.CellValue): CellValue {
  if (v === null || v === undefined) return null
  if (v instanceof Date || typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean') return v
  if (typeof v === 'object') {
    if ('result' in v) return plain((v.result ?? null) as ExcelJS.CellValue)
    if ('formula' in v || 'sharedFormula' in v) return null
    if ('richText' in v) return v.richText.map((t) => t.text).join('')
    if ('text' in v) return String(v.text)
    if ('error' in v) return null
  }
  return null
}

const cellText = (v: CellValue) => (v === null ? '' : v instanceof Date ? '' : String(v).trim())

/** Читает первый лист: все непустые строки. Шапку и колонки находит domain (managerTable, oneCTable). */
export async function readSheet(path: string): Promise<GridRow[]> {
  const wb = new ExcelJS.Workbook()
  await wb.xlsx.readFile(path)
  const ws = wb.worksheets[0]
  if (!ws) throw new Error('В файле нет листов.')
  const width = ws.columnCount
  const read = (r: number) => Array.from({ length: width }, (_, c) => plain(ws.getRow(r).getCell(c + 1).value))

  const rows: GridRow[] = []
  for (let r = 1; r <= ws.rowCount; r++) {
    const cells = read(r)
    if (cells.every((c) => cellText(c) === '' && !(c instanceof Date))) continue
    // Цвет шрифта строки — по первой непустой ячейке: так 1С красит закрытые строки.
    let fontArgb: string | null = null
    for (let c = 1; c <= width; c++) {
      const cell = ws.getRow(r).getCell(c)
      if (cellText(plain(cell.value)) === '') continue
      fontArgb = cell.font?.color?.argb ?? null
      break
    }
    rows.push({ row: r, cells, fontArgb })
  }
  return rows
}

/** Значение для сверки: ошибка Excel (#N/A) — её текст, а не пусто, иначе она совпала бы с пустой ячейкой. */
const bookValue = (v: ExcelJS.CellValue): CellValue => (typeof v === 'object' && v !== null && 'error' in v ? String(v.error) : plain(v))

/** Все листы книги для сверки: значения и формулы с результатом, который сохранил Excel. */
export async function readBook(path: string): Promise<BookSheet[]> {
  const wb = new ExcelJS.Workbook()
  await wb.xlsx.readFile(path)
  return wb.worksheets.map((ws) => {
    const cells: BookCell[][] = []
    ws.eachRow({ includeEmpty: false }, (row, r) => {
      const line: BookCell[] = []
      row.eachCell({ includeEmpty: false }, (cell, c) => {
        // Ячейки внутри объединения повторяют значение главной: сверяется только главная.
        if (cell.type === ExcelJS.ValueType.Merge) return
        line[c - 1] = cell.type === ExcelJS.ValueType.Formula ? { formula: cell.formula, result: cell.result === undefined ? undefined : bookValue(cell.result as ExcelJS.CellValue) } : bookValue(cell.value)
      })
      cells[r - 1] = line
    })
    return { name: ws.name, cells }
  })
}

/**
 * Копия книги с красным фоном в отмеченных ячейках. Формулы и поддержанное exceljs оформление не меняются.
 * recalc: книга хранит формулы без результатов (отчёт приложения) — Excel посчитает их при открытии.
 */
export async function writeMarked(src: string, dest: string, marks: Mark[], recalc: boolean) {
  const wb = new ExcelJS.Workbook()
  await wb.xlsx.readFile(src)
  for (const m of marks) {
    const ws = wb.worksheets[m.sheet]
    if (!ws) continue
    for (const c of m.cols) {
      const cell = ws.getRow(m.row).getCell(c)
      // Новый объект стиля: ячейки из файла могут делить один стиль, иначе покрасятся соседние.
      cell.style = { ...cell.style, fill: DIFF }
    }
  }
  if (recalc) wb.calcProperties.fullCalcOnLoad = true
  await wb.xlsx.writeFile(dest)
}

const REF = /(?<![A-Za-z0-9_.!'])(\$?)([A-Z]{1,3})(\$?)(\d+)(?![\d(A-Za-z_])/g

/** Сдвигает номера строк в ссылках формулы после удаления строк листа. */
export function shiftFormula(formula: string, deleted: number[]): string {
  return formula.replace(REF, (all, d1: string, col: string, d2: string, row: string) => {
    const n = Number(row)
    if (deleted.includes(n)) return all
    return `${d1}${col}${d2}${n - deleted.filter((d) => d < n).length}`
  })
}

/** Очищает строку: значения и стили всех ячеек, которые в ней есть. Ширина колонок остаётся. */
function clearRow(ws: ExcelJS.Worksheet, r: number) {
  ws.getRow(r).eachCell({ includeEmpty: true }, (cell) => {
    cell.value = null
    cell.style = {}
  })
}

/**
 * Удаляет строки: сдвигает строки ниже вверх и исправляет ссылки в формулах.
 * Своя реализация: spliceRows из exceljs оставляет часть ячеек удалённых строк.
 */
function deleteRows(ws: ExcelJS.Worksheet, deleted: number[]) {
  const del = new Set(deleted)
  const last = ws.rowCount
  const width = ws.columnCount
  // Общие (shared) формулы — в обычные: иначе после сдвига ведомая ячейка ссылается на чужую главную.
  ws.eachRow({ includeEmpty: false }, (row) => {
    row.eachCell({ includeEmpty: false }, (cell) => {
      if (cell.type === ExcelJS.ValueType.Formula) cell.value = { formula: cell.formula, result: cell.result } as ExcelJS.CellFormulaValue
    })
  })
  let target = Math.min(...deleted)
  for (let src = target; src <= last; src++) {
    if (del.has(src)) continue
    if (src !== target) {
      const from = ws.getRow(src)
      const to = ws.getRow(target)
      to.height = from.height
      for (let c = 1; c <= width; c++) {
        const a = from.getCell(c)
        const b = to.getCell(c)
        b.value = a.value
        b.style = { ...a.style }
      }
    }
    target++
  }
  for (let r = target; r <= last; r++) clearRow(ws, r)
  ws.eachRow({ includeEmpty: false }, (row) => {
    row.eachCell({ includeEmpty: false }, (cell) => {
      if (cell.type === ExcelJS.ValueType.Formula) cell.value = { formula: shiftFormula(cell.formula, deleted), result: cell.result } as ExcelJS.CellFormulaValue
    })
  })
  if (typeof ws.autoFilter === 'string') ws.autoFilter = shiftFormula(ws.autoFilter, deleted)
}

/** Исправленная копия файла менеджера: заголовки, ячейки, удалённые строки. Исходник не меняется. */
export async function writeManagerCopy(src: string, dest: string, headerRow: number, edit: ManagerEdit) {
  const wb = new ExcelJS.Workbook()
  await wb.xlsx.readFile(src)
  const ws = wb.worksheets[0]!
  for (const h of edit.headers) ws.getRow(headerRow).getCell(h.index + 1).value = h.to
  for (const c of edit.cells) {
    const cell = ws.getRow(c.row).getCell(c.col + 1)
    if (c.isDate) {
      cell.value = excelDate(c.value)
      cell.numFmt = DATE
    } else {
      cell.value = c.value
    }
  }
  if (edit.deleteRows.length) deleteRows(ws, edit.deleteRows)
  await wb.xlsx.writeFile(dest)
}

type Fill = ExcelJS.FillPattern
const solid = (fg: Partial<ExcelJS.Color> & { tint?: number }): Fill => ({ type: 'pattern', pattern: 'solid', fgColor: fg as ExcelJS.Color })
const argb = (hex: string) => ({ argb: `FF${hex.replace('#', '').slice(-6).toUpperCase()}` })

const GREY = solid({ theme: 0, tint: -0.1499 })
const SEPARATOR = solid({ theme: 4, tint: 0.3999 })
const GRAND = solid({ theme: 9, tint: 0.7999 })
const GRAND_RUB = solid({ theme: 9, tint: 0.3999 })
const PLAN_WARN = solid(argb('FFC7CE'))
const MANUAL = solid(argb('FFEB9C'))
const RED = argb('FF0000')
const DARK_RED = argb('C00000')
/** Различие при сверке с ручным отчётом. */
const DIFF = solid(RED)

const colRange = (from: string, to: string) => {
  const out: string[] = []
  for (let n = colNum(from); n <= colNum(to); n++) out.push(colLetter(n))
  return out
}

function setCell(ws: ExcelJS.Worksheet, ref: string, v: Cell) {
  const cell = ws.getCell(ref)
  if (v === null) cell.value = null
  else if (typeof v === 'object' && 'date' in v) {
    cell.value = excelDate(v.date)
    cell.numFmt = DATE
  } else if (typeof v === 'object') cell.value = v as ExcelJS.CellFormulaValue
  else cell.value = v
}

function styleRow(ws: ExcelJS.Worksheet, r: number, p: PlannedRow, L: Layout, fills: Record<Currency, string>) {
  const font = (col: string, extra: Partial<ExcelJS.Font>) => {
    const cell = ws.getCell(`${col}${r}`)
    cell.font = { ...cell.font, ...extra }
  }
  const fill = (cols: string[], f: Fill) => cols.forEach((c) => (ws.getCell(`${c}${r}`).fill = f))
  for (const c of [L.invoice, L.paid, L.debt, L.rub]) ws.getCell(`${c}${r}`).numFmt = MONEY

  const sumCols = colRange('A', L.rub)
  switch (p.kind) {
    case 'data': {
      const hex = p.currency ? fills[p.currency] : ''
      if (hex) fill(sumCols, solid(argb(hex)))
      if (p.planWarn) fill([L.plan], PLAN_WARN)
      if (p.manualPay1C && L.pay1C) fill([L.pay1C], MANUAL)
      if (p.pay1CWarn && L.pay1C) fill([L.pay1C], PLAN_WARN)
      break
    }
    case 'total':
    case 'totalRub':
      fill(sumCols, GREY)
      sumCols.forEach((c) => font(c, { bold: true }))
      font(L.number, { color: p.kind === 'total' ? DARK_RED : RED })
      font(L.currency, { color: p.kind === 'total' ? DARK_RED : RED })
      font(L.debt, { color: RED })
      break
    case 'separator':
      fill(colRange('A', L.comment), SEPARATOR)
      break
    case 'grand':
      fill(colRange(L.number, L.rub), GRAND)
      colRange(L.number, L.rub).forEach((c) => font(c, { bold: true }))
      break
    case 'grandRub':
      fill(colRange(L.number, L.debt), GRAND_RUB)
      colRange(L.number, L.rub).forEach((c) => font(c, { bold: true }))
      ;[L.number, L.customer, L.debt].forEach((c) => font(c, { color: RED }))
      ;[L.currency, L.invoice].forEach((c) => font(c, { color: argb('003300') }))
      break
    case 'subtotal':
      colRange(L.number, L.rub).forEach((c) => font(c, { bold: true, color: argb('002060') }))
      break
    case 'blank':
      break
  }
}

/** Очищает строки шаблона под шапкой: отчёт пишется заново. */
function clearBelowHeader(ws: ExcelJS.Worksheet) {
  for (let r = 2; r <= ws.rowCount; r++) clearRow(ws, r)
}

export interface ReportInput {
  template: string
  dest: string
  layout: Layout
  sheet: PlannedRow[]
  customers: PlannedRow[]
  rates: Rates
  reportDate: IsoDate
  fills: Record<Currency, string>
}

/** Отчёт из шаблона: шапка и стили шаблона, данные и формулы — заново (docs/SPEC.md, раздел 8). */
export async function writeReport(input: ReportInput) {
  const L = input.layout
  const wb = new ExcelJS.Workbook()
  await wb.xlsx.readFile(input.template)
  const ws = wb.worksheets[0]
  const ws2 = wb.worksheets[1]
  if (!ws || !ws2) throw new Error(`В шаблоне ${input.template} нужны минимум два листа: «${L.sheetTitle}» и «ЗАКАЗЧИКИ ИТОГО ДЗ».`)
  ws.name = L.sheetTitle

  // Шапка: стиль первой ячейки шаблона на все заголовки и курсы.
  const headStyle = structuredClone(ws.getCell('A1').style)
  clearBelowHeader(ws)
  for (let c = 1; c <= Math.max(ws.columnCount, colNum(L.rateLabel)); c++) ws.getRow(1).getCell(c).value = null
  const head = (ref: string, v: ExcelJS.CellValue, numFmt?: string) => {
    const cell = ws.getCell(ref)
    cell.style = structuredClone(headStyle)
    cell.value = v
    if (numFmt) cell.numFmt = numFmt
  }
  for (const [col, title] of Object.entries(L.headers)) head(`${col}1`, title)
  for (const c of ['USD', 'EUR', 'CNY'] as const) head(`${L.rate[c]}1`, input.rates[c], '0.0000')
  head(`${L.rateLabel}1`, `курс валюты на ${formatDate(input.reportDate)} г.`)

  input.sheet.forEach((p, i) => {
    const r = i + 2
    for (const [col, v] of Object.entries(p.cells)) setCell(ws, `${col}${r}`, v)
    styleRow(ws, r, p, L, input.fills)
  })
  ws.autoFilter = `A1:${L.comment}${input.sheet.length + 1}`

  clearBelowHeader(ws2)
  input.customers.forEach((p, i) => {
    const r = i + 2
    for (const [col, v] of Object.entries(p.cells)) setCell(ws2, `${col}${r}`, v)
    for (const c of ['C', 'D']) ws2.getCell(`${c}${r}`).numFmt = MONEY
    if (p.kind === 'subtotal') ['C', 'D'].forEach((c) => (ws2.getCell(`${c}${r}`).font = { bold: true }))
  })
  ws2.autoFilter = `A1:D${input.customers.length}`

  // Формулы записаны без результатов: Excel считает их при открытии.
  wb.calcProperties.fullCalcOnLoad = true
  await wb.xlsx.writeFile(input.dest)
}
