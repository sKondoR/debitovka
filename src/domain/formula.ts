import type { BookCell, BookSheet, CellValue } from './types'
import { colNum } from './values'

/**
 * Вычисление формул книги для сверки. Отчёты приложения пишутся без результатов формул (их считает Excel при открытии),
 * поэтому сверка считает их сама. Поддержано всё, что пишет report.ts: числа, строки, ссылки и диапазоны
 * (в том числе 'Лист'!$A$1:$A$9), + − *, SUM, SUBTOTAL(9), SUMIFS. Сверх того — простые формулы ручных отчётов,
 * у которых Excel не сохранил результат: / ^ % &, SUBTOTAL(109) и приоритет операций как в Excel.
 */

/** Не простое значение ячейки: формула книги или диапазон при вычислении. Date — простое значение. */
const isBoxed = (v: unknown): v is object => typeof v === 'object' && v !== null && !(v instanceof Date)

/** Ячейка с формулой. */
export const isFormula = (c: BookCell | undefined): c is { formula: string; result?: CellValue } => isBoxed(c)

class FormulaError extends Error {}

type Scalar = CellValue

/** Диапазон ячеек. Один объект на диапазон за вычисление книги: SUMIFS строит по нему индекс один раз. */
interface Area {
  id: string
  values: Scalar[]
  /** В ячейке своя формула SUBTOTAL: SUBTOTAL её пропускает. */
  subtotal: boolean[]
  /** Индексы SUMIFS по этому диапазону сумм: id диапазонов условий → (ключи условий → сумма). */
  sums: Map<string, Map<string, number>>
}

type Value = Scalar | Area

const isArea = (v: Value | undefined): v is Area => isBoxed(v)

const scalar = (v: Value): Scalar => {
  if (isArea(v)) throw new FormulaError('#VALUE!')
  return v
}

type Token = { t: 'num'; v: number } | { t: 'str'; v: string } | { t: 'ref'; sheet: string | null; from: string; to: string | null } | { t: 'fn'; v: string } | { t: 'op'; v: string }

const TOKENS: [RegExp, (m: RegExpExecArray) => Token][] = [
  [/^([A-Za-z][A-Za-z0-9.]*)\(/, (m) => ({ t: 'fn', v: m[1]!.toUpperCase() })],
  [
    /^(?:('(?:[^']|'')+'|[^\s!'"(),:+\-*/^&=<>]+)!)?(\$?[A-Za-z]{1,3}\$?\d+)(?::(\$?[A-Za-z]{1,3}\$?\d+))?/,
    (m) => ({ t: 'ref', sheet: m[1] ? m[1].replace(/^'|'$/g, '').replace(/''/g, "'") : null, from: m[2]!, to: m[3] ?? null }),
  ],
  [/^(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?/, (m) => ({ t: 'num', v: Number(m[0]) })],
  [/^"((?:[^"]|"")*)"/, (m) => ({ t: 'str', v: m[1]!.replace(/""/g, '"') })],
  [/^[-+*/^&(),%]/, (m) => ({ t: 'op', v: m[0] })],
]

/** Первое правило, которое подходит к началу строки. */
function nextToken(s: string): { token: Token; length: number } {
  for (const [re, make] of TOKENS) {
    const m = re.exec(s)
    if (m) return { token: make(m), length: m[0].length }
  }
  throw new FormulaError(`непонятный фрагмент «${s.slice(0, 10)}»`)
}

function tokenize(formula: string): Token[] {
  const out: Token[] = []
  let s = formula.trim().replace(/^=/, '')
  while ((s = s.trimStart())) {
    const { token, length } = nextToken(s)
    out.push(token)
    s = s.slice(length)
  }
  return out
}

/** «$AB$12» → строка 12, колонка 28. */
function cellRef(ref: string) {
  const m = /^\$?([A-Za-z]{1,3})\$?(\d+)$/.exec(ref)!
  return { row: Number(m[2]), col: colNum(m[1]!.toUpperCase()) }
}

/** Ошибка Excel или невычисленная формула: в арифметике и суммах она переходит в итог, как в Excel. */
const ERROR = /^#(?:НЕ ВЫЧИСЛЕНО|REF!|VALUE!|DIV\/0!|N\/A|NAME\?|NUM!|NULL!|SPILL!|CALC!)/

const throwIfError = (v: Scalar) => {
  if (typeof v === 'string' && ERROR.test(v)) throw new FormulaError(v)
}

const toNumber = (value: Value): number => {
  const v = scalar(value)
  throwIfError(v)
  if (v === null || v === '') return 0
  if (typeof v === 'number') return v
  if (typeof v === 'boolean') return v ? 1 : 0
  if (v instanceof Date) return v.getTime() / 86400000 + 25569
  const n = Number(v.replace(',', '.'))
  if (Number.isNaN(n)) throw new FormulaError('#VALUE!')
  return n
}

const toText = (value: Value): string => {
  const v = scalar(value)
  return v === null ? '' : typeof v === 'number' ? String(v) : v instanceof Date ? String(toNumber(v)) : String(v)
}

/** Ключ для условия SUMIFS: текст без регистра и пробелов по краям; число и дата — их запись, поэтому «123» = 123, как в Excel. */
const critKey = (v: Scalar) => (v instanceof Date ? String(toNumber(v)) : String(v ?? '').trim().toLowerCase())

const sumAreas = (args: Value[], skipSubtotal: boolean) => {
  let sum = 0
  for (const a of args) {
    if (!isArea(a)) sum += toNumber(a)
    else a.values.forEach((v, i) => {
      if (skipSubtotal && a.subtotal[i]) return
      throwIfError(v)
      if (typeof v === 'number') sum += v
    })
  }
  return sum
}

const FUNCTIONS: Record<string, (args: Value[]) => Scalar> = {
  SUM: (args) => sumAreas(args, false),
  SUBTOTAL: ([fn, ...rest]) => {
    const n = toNumber(fn ?? null)
    if (n !== 9 && n !== 109) throw new FormulaError(`SUBTOTAL(${n}) не поддержан`)
    return sumAreas(rest, true)
  },
  // Условие — равенство («=» в начале допускается). Сравнения (<, >) и подстановочные знаки (* ? ~) не поддержаны:
  // такая формула видна как невычисленная, а не даёт неверную сумму. Индекс по сочетанию диапазонов строится один раз:
  // лист заказчиков вызывает SUMIFS по тем же диапазонам на каждой строке.
  SUMIFS: ([sum, ...pairs]) => {
    const areas = pairs.filter((_, i) => i % 2 === 0)
    const crits = pairs.filter((_, i) => i % 2 === 1).map(scalar)
    if (crits.some((c) => typeof c === 'string' && /^[<>]|[*?~]/.test(c))) throw new FormulaError('условие SUMIFS не поддержано')
    if (!isArea(sum) || !areas.length || areas.length !== crits.length) throw new FormulaError('#VALUE!')
    const ranges = areas.filter(isArea).filter((a) => a.values.length === sum.values.length)
    if (ranges.length !== areas.length) throw new FormulaError('#VALUE!')
    const id = ranges.map((a) => a.id).join('|')
    let index = sum.sums.get(id)
    if (!index) {
      const built = new Map<string, number>()
      sum.values.forEach((v, i) => {
        if (typeof v !== 'number') return
        const k = ranges.map((a) => critKey(a.values[i]!)).join('\u0000')
        built.set(k, (built.get(k) ?? 0) + v)
      })
      sum.sums.set(id, built)
      index = built
    }
    return index.get(crits.map((c) => critKey(typeof c === 'string' ? c.replace(/^=/, '') : c)).join('\u0000')) ?? 0
  },
}

/**
 * Значения всех ячеек книги: формула с сохранённым результатом → результат, без результата → вычисленное значение.
 * Формулу, которую посчитать нельзя, заменяет текст «#НЕ ВЫЧИСЛЕНО: =…»: при сверке она видна как различие.
 */
export function evaluateBook(book: BookSheet[]): CellValue[][][] {
  const memo = new Map<string, Scalar>()
  const busy = new Set<string>()
  const areas = new Map<string, Area>()
  const byName = new Map(book.map((s, i) => [s.name.toLowerCase(), i]))

  const cellValue = (sheet: number, row: number, col: number): Scalar => {
    const raw = book[sheet]?.cells[row - 1]?.[col - 1] ?? null
    if (!isFormula(raw)) return raw
    if (raw.result !== undefined) return raw.result
    const key = `${sheet}:${row}:${col}`
    const known = memo.get(key)
    if (known !== undefined) return known
    if (busy.has(key)) throw new FormulaError('циклическая ссылка')
    busy.add(key)
    let v: Scalar
    try {
      v = calc(raw.formula, sheet)
    } catch (err) {
      if (!(err instanceof FormulaError)) throw err
      v = err.message.startsWith('#') ? err.message : `#НЕ ВЫЧИСЛЕНО: =${raw.formula}`
    } finally {
      busy.delete(key)
    }
    memo.set(key, v)
    return v
  }

  const area = (sheet: number, from: string, to: string): Area => {
    const a = cellRef(from)
    const b = cellRef(to)
    const id = `${sheet}:${a.row}:${a.col}:${b.row}:${b.col}`
    const known = areas.get(id)
    if (known) return known
    const made: Area = { id, values: [], subtotal: [], sums: new Map() }
    for (let r = Math.min(a.row, b.row); r <= Math.max(a.row, b.row); r++)
      for (let c = Math.min(a.col, b.col); c <= Math.max(a.col, b.col); c++) {
        const raw = book[sheet]?.cells[r - 1]?.[c - 1]
        made.values.push(cellValue(sheet, r, c))
        made.subtotal.push(isFormula(raw) && /SUBTOTAL\s*\(/i.test(raw.formula))
      }
    areas.set(id, made)
    return made
  }

  const calc = (formula: string, sheet: number): Scalar => {
    const tokens = tokenize(formula)
    let i = 0
    /** Забирает знак, если следующий токен — один из ops. */
    const takeOp = (...ops: string[]) => {
      const t = tokens[i]
      if (t?.t !== 'op' || !ops.includes(t.v)) return null
      i++
      return t.v
    }
    const expect = (v: string) => {
      if (!takeOp(v)) throw new FormulaError(`ожидалось «${v}»`)
    }

    const primary = (): Value => {
      const t = tokens[i++]
      if (!t) throw new FormulaError('формула оборвана')
      if (t.t === 'num' || t.t === 'str') return t.v
      if (t.t === 'ref') {
        const s = t.sheet === null ? sheet : byName.get(t.sheet.toLowerCase())
        if (s === undefined) throw new FormulaError('#REF!')
        if (t.to) return area(s, t.from, t.to)
        const a = cellRef(t.from)
        return cellValue(s, a.row, a.col)
      }
      if (t.t === 'fn') {
        const fn = FUNCTIONS[t.v]
        if (!fn) throw new FormulaError(`функция ${t.v} не поддержана`)
        const args: Value[] = []
        if (!takeOp(')')) {
          do args.push(concat())
          while (takeOp(','))
          expect(')')
        }
        return fn(args)
      }
      if (t.v === '(') {
        const v = concat()
        expect(')')
        return v
      }
      throw new FormulaError(`лишний знак «${t.v}»`)
    }
    // Приоритет как в Excel: знак числа, затем %, затем ^ (-2^2 = 4), затем * /, + −, &.
    const percent = (): Value => {
      let v = primary()
      while (takeOp('%')) v = toNumber(v) / 100
      return v
    }
    const unary = (): Value => {
      const op = takeOp('-', '+')
      if (!op) return percent()
      const v = toNumber(unary())
      return op === '-' ? -v : v
    }
    const power = (): Value => {
      let v = unary()
      while (takeOp('^')) v = toNumber(v) ** toNumber(unary())
      return v
    }
    const term = (): Value => {
      let v = power()
      let op
      while ((op = takeOp('*', '/'))) {
        const b = toNumber(power())
        if (op === '/' && b === 0) throw new FormulaError('#DIV/0!')
        v = op === '*' ? toNumber(v) * b : toNumber(v) / b
      }
      return v
    }
    const additive = (): Value => {
      let v = term()
      let op
      while ((op = takeOp('+', '-'))) {
        const b = toNumber(term())
        v = op === '+' ? toNumber(v) + b : toNumber(v) - b
      }
      return v
    }
    const concat = (): Value => {
      let v = additive()
      while (takeOp('&')) v = toText(v) + toText(additive())
      return v
    }

    const v = concat()
    if (i < tokens.length) throw new FormulaError('лишний текст в конце формулы')
    return scalar(v)
  }

  return book.map((s, si) => s.cells.map((row, ri) => Array.from(row, (_, ci) => cellValue(si, ri + 1, ci + 1))))
}
