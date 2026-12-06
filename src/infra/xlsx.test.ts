import { mkdtemp } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import ExcelJS from 'exceljs'
import { describe, expect, it } from 'vitest'
import { shiftFormula, writeManagerCopy } from './xlsx'

const REFS = join(process.cwd(), 'refs files')

describe('копия образца менеджера', () => {
  it('удаление строки сдвигает все колонки, включая комментарий', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'debitorka-copy-'))
    const dest = join(dir, 'copy.xlsx')
    await writeManagerCopy(join(REFS, 'managers', 'ДЗ Рома 01.12.xlsx'), dest, 1, { skip: null, deleteRows: [2], cells: [], headers: [], sections: {}, log: [], remember: [] })
    const wb = new ExcelJS.Workbook()
    await wb.xlsx.readFile(dest)
    const ws = wb.worksheets[0]!
    // Было: строка 2 — ИТЦБ-001171 с комментарием в L, строка 4 — ИТЦБ-224578.
    expect(ws.getCell('B3').value).toBe('ИТЦБ-224578')
    expect(ws.getCell('G3').formula).toBe('E3-F3')
    expect(String(ws.getCell('L2').value ?? '')).not.toContain('претензионное')
    expect(ws.getCell('B9').value ?? null).toBeNull()
  })
})

describe('сдвиг формул', () => {
  it('сдвигает строки ниже удалённых и не трогает функции', () => {
    expect(shiftFormula('E5-F5', [3])).toBe('E4-F4')
    expect(shiftFormula('SUM(E2:E9)*$K$1', [3, 4])).toBe('SUM(E2:E7)*$K$1')
    expect(shiftFormula('LOG10(A5)', [1])).toBe('LOG10(A4)')
  })
})
