import type { BookCell, BookSheet, CellValue } from './types'

/**
 * Вычисление формул книги для сверки. Отчёты приложения пишутся без результатов формул (их считает Excel при открытии),
 * поэтому сверка считает их сама. Поддержано то, что пишет report.ts: числа, строки, ссылки и диапазоны
 * (в том числе 'Лист'!$A$1:$A$9), + − * / ^ &, SUM, SUBTOTAL(9), SUMIFS.
 */

/** Ячейка с формулой. */
export const isFormula = (c: BookCell | undefined): c is { formula: string; result?: CellValue } =>
  typeof c === 'object' && c !== null && !(c instanceof Date)

class FormulaError extends Error {}

type Scalar = CellValue
/** Диапазон: значения по строкам; subtotal — в ячейке своя формула SUBTOTAL, её SUBTOTAL пропускает. */
interface Range {
  range: { value: Scalar; subtotal: boolean }[]
}
type Value = Scalar | Range

const isRange = (v: Value): v is Range => typeof v === 'object' && v !== null && !(v instanceof Date)

type Token = { t: 'num'; v: number } | { t: 'str'; v: string } | { t: 'ref'; sheet: string | null; from: string; to: string | null } | { t: 'fn'; v: string } | { t: 'op'; v: string }

const TOKENS: [RegExp, (m: RegExpExecArray) => Token][] = [
  [/^([A-Za-z][A-Za-z0-9.]*)\(/, (m) => ({ t: 'fn', v: m[1]!.toUpperCase() })],
  [
    /^(?:('(?:[^']|'')+'|[^\s!'"(),:+\-*/^&=<>]+)!)?(\$?[A-Za-z]{1,3}\$?\d+)(?::(\$?[A-Za-z]{1,3}\$?\d+))?/,
    (m) => ({ t: 'ref', sheet: m[1] ? m[1].replace(/^'|'$/g, '').replace(/''/g, "'") : null, from: m[2]!, to: m[3] ?? null }),
  ],
  [/^\d+(?:\.\d+)?(?:[eE][+-]?\d+)?/, (m) => ({ t: 'num', v: Number(m[0]) })],
  [/^"((?:[^"]|"")*)"/, (m) => ({ t: 'str', v: m[1]!.replace(/""/g, '"') })],
  [/^[-+*/^&(),]/, (m) => ({ t: 'op', v: m[0] })],
]

function tokenize(formula: string): Token[] {
  const out: Token[] = []
  let s = formula.trim().replace(/^=/, '')
  while (s) {
    const ws = /^\s+/.exec(s)
    if (ws) {
      s = s.slice(ws[0].length)
      continue
    }
    const hit = TOKENS.map(([re, make]) => {
      const m = re.exec(s)
      return m && { m, make }
    }).find(Boolean)
    if (!hit) throw new FormulaError(`непонятный фрагмент «${s.slice(0, 10)}»`)
    out.push(hit.make(hit.m))
    s = s.slice(hit.m[0].length)
  }
  return out
}

/** «$AB$12» → строка 12, колонка 28. */
function cellRef(ref: string) {
  const m = /^\$?([A-Za-z]{1,3})\$?(\d+)$/.exec(ref)!
  const col = [...m[1]!.toUpperCase()].reduce((n, ch) => n * 26 + ch.charCodeAt(0) - 64, 0)
  return { row: Number(m[2]), col }
}

const toNumber = (v: Value): number => {
  if (isRange(v)) throw new FormulaError('#VALUE!')
  if (v === null || v === '') return 0
  if (typeof v === 'number') return v
  if (typeof v === 'boolean') return v ? 1 : 0
  if (v instanceof Date) return v.getTime() / 86400000 + 25569
  const n = Number(v.replace(',', '.'))
  if (Number.isNaN(n)) throw new FormulaError('#VALUE!')
  return n
}

const toText = (v: Value): string => {
  if (isRange(v)) throw new FormulaError('#VALUE!')
  return v === null ? '' : typeof v === 'number' ? String(v) : v instanceof Date ? String(toNumber(v)) : String(v)
}

/** Условие SUMIFS: равенство без учёта регистра, «=» в начале допускается. */
function matches(cell: Scalar, crit: Scalar): boolean {
  const c = crit instanceof Date ? toNumber(crit) : crit
  if (typeof c === 'number') return typeof cell === 'number' && cell === c
  const want = String(c ?? '').replace(/^=/, '').toLowerCase()
  return (cell === null ? '' : cell instanceof Date ? '' : String(cell)).trim().toLowerCase() === want
}

const sumRange = (args: Value[], skipSubtotal: boolean) => {
  let sum = 0
  for (const a of args) {
    if (!isRange(a)) sum += toNumber(a)
    else for (const c of a.range) if (typeof c.value === 'number' && !(skipSubtotal && c.subtotal)) sum += c.value
  }
  return sum
}

const FUNCTIONS: Record<string, (args: Value[]) => Scalar> = {
  SUM: (args) => sumRange(args, false),
  SUBTOTAL: ([fn, ...rest]) => {
    const n = toNumber(fn ?? null)
    if (n !== 9 && n !== 109) throw new FormulaError(`SUBTOTAL(${n}) не поддержан`)
    return sumRange(rest, true)
  },
  SUMIFS: ([sum, ...pairs]) => {
    if (!sum || !isRange(sum) || pairs.length % 2) throw new FormulaError('#VALUE!')
    let total = 0
    sum.range.forEach((cell, i) => {
      for (let p = 0; p < pairs.length; p += 2) {
        const range = pairs[p]!
        if (!isRange(range) || range.range.length !== sum.range.length) throw new FormulaError('#VALUE!')
        if (!matches(range.range[i]!.value, isRange(pairs[p + 1]!) ? null : (pairs[p + 1] as Scalar))) return
      }
      if (typeof cell.value === 'number') total += cell.value
    })
    return total
  },
}

/**
 * Значения всех ячеек книги: формула с сохранённым результатом → результат, без результата → вычисленное значение.
 * Формулу, которую посчитать нельзя, заменяет текст «#НЕ ВЫЧИСЛЕНО: =…»: при сверке она видна как различие.
 */
export function evaluateBook(book: BookSheet[]): CellValue[][][] {
  const memo = new Map<string, Scalar>()
  const busy = new Set<string>()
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

  const calc = (formula: string, sheet: number): Scalar => {
    const tokens = tokenize(formula)
    let i = 0
    const peek = () => tokens[i]
    const isOp = (v: string) => {
      const t = peek()
      return t?.t === 'op' && t.v === v
    }
    const expect = (v: string) => {
      if (!isOp(v)) throw new FormulaError(`ожидалось «${v}»`)
      i++
    }

    const ref = (t: Extract<Token, { t: 'ref' }>): Value => {
      const s = t.sheet === null ? sheet : byName.get(t.sheet.toLowerCase())
      if (s === undefined) throw new FormulaError('#REF!')
      const a = cellRef(t.from)
      if (!t.to) return cellValue(s, a.row, a.col)
      const b = cellRef(t.to)
      const range: Range['range'] = []
      for (let r = Math.min(a.row, b.row); r <= Math.max(a.row, b.row); r++)
        for (let c = Math.min(a.col, b.col); c <= Math.max(a.col, b.col); c++) {
          const raw = book[s]?.cells[r - 1]?.[c - 1]
          range.push({ value: cellValue(s, r, c), subtotal: isFormula(raw) && /SUBTOTAL\s*\(/i.test(raw.formula) })
        }
      return { range }
    }

    const primary = (): Value => {
      const t = tokens[i++]
      if (!t) throw new FormulaError('формула оборвана')
      if (t.t === 'num' || t.t === 'str') return t.v
      if (t.t === 'ref') return ref(t)
      if (t.t === 'fn') {
        const fn = FUNCTIONS[t.v]
        if (!fn) throw new FormulaError(`функция ${t.v} не поддержана`)
        const args: Value[] = []
        if (!isOp(')'))
          for (;;) {
            args.push(concat())
            if (!isOp(',')) break
            i++
          }
        expect(')')
        return fn(args)
      }
      if (t.v === '(') {
        const v = concat()
        expect(')')
        return v
      }
      throw new FormulaError(`лишний знак «${t.v}»`)
    }
    const power = (): Value => {
      let v = primary()
      while (isOp('^')) {
        i++
        v = toNumber(v) ** toNumber(primary())
      }
      return v
    }
    const unary = (): Value => {
      if (isOp('-')) {
        i++
        return -toNumber(unary())
      }
      if (isOp('+')) {
        i++
        return toNumber(unary())
      }
      return power()
    }
    const term = (): Value => {
      let v = unary()
      while (isOp('*') || isOp('/')) {
        const op = (tokens[i++] as { v: string }).v
        const b = toNumber(unary())
        if (op === '/' && b === 0) throw new FormulaError('#DIV/0!')
        v = op === '*' ? toNumber(v) * b : toNumber(v) / b
      }
      return v
    }
    const additive = (): Value => {
      let v = term()
      while (isOp('+') || isOp('-')) {
        const op = (tokens[i++] as { v: string }).v
        const b = toNumber(term())
        v = op === '+' ? toNumber(v) + b : toNumber(v) - b
      }
      return v
    }
    const concat = (): Value => {
      let v = additive()
      while (isOp('&')) {
        i++
        v = toText(v) + toText(additive())
      }
      return v
    }

    const v = concat()
    if (i < tokens.length) throw new FormulaError('лишний текст в конце формулы')
    if (isRange(v)) throw new FormulaError('#VALUE!')
    return v
  }

  return book.map((s, si) => s.cells.map((row, ri) => Array.from(row, (_, ci) => cellValue(si, ri + 1, ci + 1))))
}
