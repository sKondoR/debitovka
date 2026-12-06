import { access, mkdir, mkdtemp } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import ExcelJS from 'exceljs'
import { beforeAll, describe, expect, it } from 'vitest'
import { defaultSettings } from '../domain/settings'
import type { Settings } from '../domain/types'
import { createSession } from './session'
import type { LogLevel } from './stages'
import { resultsFolder } from './stages'

const REFS = join(process.cwd(), 'refs files')
const d = (s: string) => new Date(`${s}T00:00:00Z`)

/** Файл менеджера той же структуры, что образец «ДЗ Рома 01.12.xlsx». */
async function managerFile(path: string) {
  const wb = new ExcelJS.Workbook()
  const ws = wb.addWorksheet('Дебиторка')
  ws.addRow(['Менеджер', '№ заказа', 'Заказчик', 'Валюта', 'Сумма счета', 'Сумма оплаты', 'ДЗ по счету', 'В руб. (USD/EUR)', 'Дата последней реализации', 'Дата платежа (1С)', 'Дата оплаты (план)', 83.04])
  const rows: ExcelJS.CellValue[][] = [
    ['Иванов Иван', 'ИТЦБ-000001', 'Альфа, ООО', 'руб.', 1000, 0, null, null, null, null, d('2026-12-20'), 'коммент 1'],
    ['Иванов Иван', 'ИТЦБ-000002', 'Бета', 'руб.', 2000, 2000, null, null, null, null, d('2026-12-20')],
    ['Иванов Иван', 'ИТЦБ-000003', 'НИИ ТП', 'USD', 300, 0, null, null, d('2026-10-01'), d('2026-11-01'), 'иск выигран'],
    ['Иванов Иван', 'ИТЦБ-000004', 'Гамма', 'руб.', 4000, 1000, null, null, d('2026-11-15'), d('2026-12-10'), d('2026-11-25')],
  ]
  rows.forEach((r, i) => {
    const row = ws.addRow(r)
    row.getCell(7).value = { formula: `E${i + 2}-F${i + 2}` } as ExcelJS.CellFormulaValue
  })
  await wb.xlsx.writeFile(path)
}

/** Выгрузка 1С той же структуры, что образец «1с рома 01.12.xlsx». Серые строки — шрифт A0A0A4. */
async function oneCFile(path: string) {
  const wb = new ExcelJS.Workbook()
  const ws = wb.addWorksheet('TDSheet')
  ws.addRow(['Размещен к закупке', 'Клиент', 'Номер', 'Резевный счет', 'ИНК образцы', 'Валюта', '% оплаты', '% отгрузки', 'Сумма', 'Долг клиента', 'Дата отгрузки, факт'])
  const rows: [ExcelJS.CellValue[], boolean][] = [
    [['Да', 'ООО "Альфа"', 'ИТЦБ-000001', 'Нет', 'Нет', 'руб.', 0, 100, 1000, 1000, '20.11.2026'], false],
    [['Да', 'Бета', 'ИТЦБ-000002', 'Нет', 'Нет', 'руб.', 100, 100, 2000, 0, '01.11.2026'], false],
    [['Да', 'АО "НИИ Точных приборов"', 'ИТЦБ-000003', 'Нет', 'Нет', 'USD', 0, 100, 300, 300, '01.10.2026'], false],
    [['Да', 'Дельта', 'ИТЦБ-000009', 'Нет', 'Нет', 'руб.', 10, 100, 5000, 4500, '01.11.2026'], false],
    [['Да', 'Эпсилон', 'ИТЦБ-000010', 'Да', 'Нет', 'руб.', 10, 100, 5000, 4500, '01.11.2026'], false],
    [['Да', 'Гамма', 'ИТЦБ-000004', 'Нет', 'Нет', 'руб.', 100, 100, 4000, 0, '15.11.2026'], true],
  ]
  for (const [r, grey] of rows) {
    const row = ws.addRow(r)
    row.eachCell((c) => (c.font = { color: { argb: grey ? 'FFA0A0A4' : 'FF333333' } }))
  }
  await wb.xlsx.writeFile(path)
}

describe('сессия этапов на синтетических файлах', () => {
  let s: Settings
  const lines: [LogLevel, string][] = []
  const log = (l: LogLevel, t: string) => lines.push([l, t])
  const session = createSession({ get: () => s, save: async (next) => void (s = next) }, log)

  beforeAll(async () => {
    const root = await mkdtemp(join(tmpdir(), 'debitorka-'))
    s = defaultSettings()
    s.paths = {
      templateGeneral: join(REFS, 'ОБЩАЯ.xlsx'),
      templateDebt: join(REFS, 'ДЗ.xlsx'),
      managersDir: join(root, 'managers'),
      oneCDir: join(root, '1c'),
      resultsDir: join(root, 'out'),
    }
    for (const p of [s.paths.managersDir, s.paths.oneCDir, s.paths.resultsDir]) await mkdir(p)
    s.reportDate = '2026-12-05'
    s.rates = { USD: 80, EUR: 90, CNY: 11 }
    s.rules.rememberMappings = true
    s.managers = [{ id: 'm1', lastName: 'Иванов', firstName: 'Иван', email: 'i@x.ru', manualPay1C: true }]
    await managerFile(join(s.paths.managersDir, 'Иванов ДЗ 01.12.xlsx'))
    await oneCFile(join(s.paths.oneCDir, 'Иванов 1С 01.12.xlsx'))
  })

  it('одобрение без проверки — ошибка', async () => {
    await expect(session.approve([])).rejects.toThrow(/Сначала нажмите/)
  })

  it('этап A: экран одобрения, копия с правками, письмо, память сопоставлений', async () => {
    const checked = await session.check()
    expect(checked.check?.managers).toHaveLength(1)
    const m = checked.check!.managers[0]!
    expect(m.proposals.map((p) => p.kind).sort()).toEqual(['firm', 'paid'])
    expect([m.missingCount, m.greyCount]).toEqual([1, 1])

    const approved = await session.approve(m.proposals.map((p) => p.id))
    expect(approved.check).toBeNull()
    expect(approved.letters.map((l) => l.id)).toEqual(['A-m1'])
    expect(approved.letters[0]!.html).toContain('ИТЦБ-000009')
    expect(s.mappings).toEqual([{ kind: 'firm', from: 'НИИ ТП', to: 'АО "НИИ Точных приборов"' }])
    // Окно получает новые пары вместе с состоянием: его копия настроек не затрёт их.
    expect(approved.remembered).toEqual(s.mappings)

    const wb = new ExcelJS.Workbook()
    await wb.xlsx.readFile(join(resultsFolder(s).copies, 'Иванов ДЗ 01.12.xlsx'))
    const ws = wb.worksheets[0]!
    // Строка 3 (оплаченный ИТЦБ-000002) удалена, формулы ниже сдвинуты.
    expect(ws.getCell('B3').value).toBe('ИТЦБ-000003')
    expect(ws.getCell('G3').formula).toBe('E3-F3')
    expect(ws.getCell('C2').value).toBe('ООО "Альфа"')
    expect(ws.getCell('C3').value).toBe('АО "НИИ Точных приборов"')
    expect(ws.getCell('I2').value).toEqual(d('2026-11-20'))
    expect(lines.some(([, t]) => t.includes('ИТЦБ-000004') && t.includes('есть в файле менеджера'))).toBe(true)
  })

  it('этап B: ОБЩАЯ и ДЗ с формулами и курсами, письмо о дате оплаты', async () => {
    const built = await session.build()
    const folder = resultsFolder(s)
    expect(built.files).toEqual([join(folder.dir, 'ОБЩАЯ ДЗ 05.12.2026.xlsx'), join(folder.dir, 'ДЗ 05.12.2026.xlsx')])
    expect(built.letters.map((l) => l.id)).toEqual(['A-m1', 'B-m1'])

    const g = new ExcelJS.Workbook()
    await g.xlsx.readFile(built.files[0]!)
    const gs = g.worksheets[0]!
    expect(gs.name).toBe('Дебиторка')
    expect(gs.getCell('K1').value).toBe(80)
    expect(gs.getCell('M1').value).toBe(11)
    expect(gs.getCell('N1').value).toBe('курс валюты на 05.12.2026 г.')
    expect(gs.getCell('A2').value).toBe('Иванов Иван')
    expect(gs.getCell('H3').formula).toBe('G3*$K$1')
    expect(gs.getCell('K2').value).toBe('коммент 1')
    expect(String(g.worksheets[1]!.getCell('C2').formula)).toContain('SUMIFS')

    const z = new ExcelJS.Workbook()
    await z.xlsx.readFile(built.files[1]!)
    const zs = z.worksheets[0]!
    expect(zs.name).toBe('Дебиторка 100% отгрузка')
    expect(zs.getCell('N1').value).toBe(11)
    expect(zs.getCell('O1').value).toBe('курс валюты на 05.12.2026 г.')
    // ИТЦБ-000003: платёж 1С 01.11 ≤ 05.12. ИТЦБ-000001: платежа 1С нет — остаётся.
    // ИТЦБ-000004: платёж 1С 10.12 — позже даты отчёта, удалён (план 25.11 не важен).
    expect([zs.getCell('B2').value, zs.getCell('B3').value]).toEqual(['ИТЦБ-000003', 'ИТЦБ-000001'])
    expect(zs.getCell('J2').value).toEqual(d('2026-11-01'))
    expect(zs.getCell('B4').value).toBe('ИТОГО')
    const letter = built.letters[1]!
    // В письме: новая дата оплаты — у ИТЦБ-000003 (текст в плане); нет даты платежа (1С) — у ИТЦБ-000001.
    expect(letter.html).toContain('Нужна новая дата оплаты')
    expect(letter.html).toContain('Нет даты платежа (1С)')
    expect(letter.text).toMatch(/Нет даты платежа \(1С\)[\s\S]*ИТЦБ-000001/)
    expect(letter.text).not.toMatch(/Нужна новая дата оплаты[^]*ИТЦБ-000001[^]*Нет даты платежа/)
    expect(lines.some(([l, t]) => l === 'warn' && t.includes('вручную'))).toBe(true)

    // В шаблонах из «refs files» есть данные: от них не должно остаться ни одного значения.
    const leftovers: string[] = []
    for (const [ws, used] of [[gs, 4], [zs, 2]] as const) {
      ws.eachRow((row, n) => {
        row.eachCell((c) => {
          const v = String(c.value ?? '')
          if (/постоплата|нет понимания|иск выигран|ИТЦБ-0072|АС26-000111|^Г$|^В$/.test(v) && !(n <= used + 1 && v === 'иск выигран')) leftovers.push(`${ws.name}!${c.address}=${v}`)
        })
      })
    }
    expect(leftovers).toEqual([])
  })

  it('новая проверка сбрасывает этап B: отчёты, файлы и письма о дате оплаты', async () => {
    const folder = resultsFolder(s)
    const checked = await session.check()
    expect(checked.files).toEqual([])
    expect(checked.letters.map((l) => l.id)).toEqual(['A-m1'])
    for (const p of [folder.general, folder.debt]) await expect(access(p)).rejects.toThrow()
    expect(lines.some(([, t]) => t.startsWith('Этап 2 сброшен'))).toBe(true)

    // Фирма из памяти исправляется без вопроса: повторное одобрение не дублирует пару.
    const m = checked.check!.managers[0]!
    expect(m.proposals.map((p) => p.kind)).toEqual(['paid'])
    const again = await session.approve(m.proposals.map((p) => p.id))
    expect(s.mappings).toHaveLength(1)
    expect(again.remembered).toEqual([])
  })

  it('этап во время другого этапа — ошибка', async () => {
    const first = session.check()
    await expect(session.build()).rejects.toThrow(/Подождите/)
    await first
  })
})
