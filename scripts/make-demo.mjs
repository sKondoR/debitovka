// Демо-данные для ручной проверки: два менеджера, их файлы и выгрузки 1С в папке demo/.
// Запуск: node scripts/make-demo.mjs. Оформление файлов — из образцов в «refs files»:
// шапка, ширина колонок, закрепление, фильтр и стили строк те же, меняются только данные.
import { mkdir } from 'node:fs/promises'
import ExcelJS from 'exceljs'

const d = (s) => new Date(`${s}T00:00:00Z`)
const SAMPLE_MANAGER = 'refs files/managers/ДЗ Рома 01.12.xlsx'
const SAMPLE_1C = 'refs files/1C/1с рома 01.12.xlsx'

/** Стили ячеек строки образца по колонкам — до очистки листа. */
const rowStyles = (ws, r, width) => Array.from({ length: width }, (_, c) => structuredClone(ws.getRow(r).getCell(c + 1).style))

/** Очищает строки под шапкой: значения и стили. */
function clearBelowHeader(ws) {
  for (let r = 2; r <= ws.rowCount; r++) {
    ws.getRow(r).eachCell({ includeEmpty: true }, (c) => {
      c.value = null
      c.style = {}
    })
  }
}

/** Пишет строки данных со стилем строки образца. */
function writeRows(ws, rows, styleFor) {
  rows.forEach((values, i) => {
    const row = ws.getRow(i + 2)
    styleFor(values, i).forEach((style, c) => (row.getCell(c + 1).style = structuredClone(style)))
    values.forEach((v, c) => (row.getCell(c + 1).value = v))
  })
}

async function managerFile(path, name, rows) {
  const wb = new ExcelJS.Workbook()
  await wb.xlsx.readFile(SAMPLE_MANAGER)
  const ws = wb.worksheets[0]
  const width = 12
  // Строка 2 образца — обычный заказ, строка 5 — заливка валютного блока.
  const plain = rowStyles(ws, 2, width)
  const foreign = rowStyles(ws, 5, width)
  for (const st of [...plain, ...foreign]) st.font = { ...st.font, color: undefined }
  clearBelowHeader(ws)
  const data = rows.map((r, i) => {
    const values = [name, ...r]
    values[6] = { formula: `E${i + 2}-F${i + 2}` }
    return values
  })
  writeRows(ws, data, (values) => (values[3] === 'руб.' ? plain : foreign.map((f, c) => (c < 8 ? f : plain[c]))))
  await wb.xlsx.writeFile(path)
}

async function oneCFile(path, rows) {
  const wb = new ExcelJS.Workbook()
  await wb.xlsx.readFile(SAMPLE_1C)
  const ws = wb.worksheets[0]
  const width = 11
  // В образце строка 2 — серая (закрыта бухгалтерией), строка 4 — обычная.
  const grey = rowStyles(ws, 2, width)
  const open = rowStyles(ws, 4, width)
  clearBelowHeader(ws)
  writeRows(
    ws,
    rows.map(([r]) => r),
    (_, i) => (rows[i][1] ? grey : open),
  )
  await wb.xlsx.writeFile(path)
}

for (const dir of ['demo/менеджеры', 'demo/1С', 'demo/результаты']) await mkdir(dir, { recursive: true })

await managerFile('demo/менеджеры/Иванов ДЗ 01.12.xlsx', 'Иванов Иван', [
  ['ИТЦБ-000101', 'Альфа, ООО', 'руб.', 1692336.11, 894651.16, null, null, null, null, d('2026-12-01'), 'Направлено претензионное письмо'],
  ['ИТЦБ-000102', 'Бета', 'руб.', 2000, 2000, null, null, null, null, d('2026-12-20')],
  ['ИТЦБ-000103', 'НИИ ТП', 'USD', 304365.41, 0, null, null, d('2026-10-01'), d('2026-11-01'), 'иск выигран'],
  ['ИТЦБ-000104', 'Гамма', 'руб.', 4602352.44, 2301176.19, null, null, d('2026-11-15'), null, d('2026-12-25')],
  ['ИТЦБ-000105', 'Дзета', 'руб.', 5000, 0, null, null, null, null, null],
  ['ИТЦБ-000105', 'Дзета', 'руб.', 5000, 0, null, null, null, null, null],
])
await oneCFile('demo/1С/Иванов 1С 01.12.xlsx', [
  [['Да', 'ООО "Альфа"', 'ИТЦБ-000101', 'Нет', 'Нет', 'руб.', 53, 100, 1692336.11, 797684.95, '20.11.2026'], false],
  [['Да', 'Бета', 'ИТЦБ-000102', 'Нет', 'Нет', 'руб.', 100, 100, 2000, 0, '01.11.2026'], false],
  [['Да', 'АО "НИИ Точных приборов"', 'ИТЦБ-000103', 'Нет', 'Нет', 'USD', 0, 100, 304365.41, 304365.41, '01.10.2026'], false],
  [['Да', 'Дельта', 'ИТЦБ-000109', 'Нет', 'Нет', 'руб.', 10, 100, 56696618.09, 51026956.28, '01.11.2026'], false],
  [['Да', 'Эпсилон', 'ИТЦБ-000110', 'Да', 'Нет', 'руб.', 10, 100, 5000, 4500, '01.11.2026'], false],
  [['Да', 'Гамма', 'ИТЦБ-000104', 'Нет', 'Нет', 'руб.', 100, 100, 4602352.44, 0, '15.11.2026'], true],
  [['Да', 'Дзета', 'ИТЦБ-000105', 'Нет', 'Нет', 'руб.', 0, 50, 5000, 5000, ''], false],
])

await managerFile('demo/менеджеры/Петрова ДЗ 01.12.xlsx', 'Петрова Анна', [
  ['АС26-000111', 'КБ Модуль', 'руб.', 8866628.89, 0, null, null, d('2026-11-11'), d('2026-11-20'), d('2026-11-30')],
  ['АС26-000236', 'СПБ ООО', 'EUR', 117601.39, 50000, null, null, null, null, d('2026-12-04')],
  ['АС26-000147', 'НИИ ТП', 'руб.', 1135656.38, 0, null, null, null, null, d('2026-12-29')],
])
await oneCFile('demo/1С/Петрова 1С 01.12.xlsx', [
  [['Да', 'КБ Модуль', 'АС26-000111', 'Нет', 'Нет', 'руб.', 0, 100, 8866628.89, 8866628.89, '11.11.2026'], false],
  [['Да', 'СПБ, ООО', 'АС26-000236', 'Нет', 'Нет', 'EUR', 42, 100, 117601.39, 67601.39, '25.11.2026'], false],
  [['Да', 'СПБ, ООО', 'АС26-000236', 'Нет', 'Нет', 'EUR', 0, 0, 2000, 2000, ''], false],
  [['Да', 'НИИ ТП', 'АС26-000147', 'Нет', 'Нет', 'руб.', 0, 0, 1135656.38, 1135656.38, ''], false],
  [['Да', 'Омега', 'АС26-000300', 'Нет', 'Да', 'руб.', 0, 100, 900, 900, '01.11.2026'], false],
])
console.log('Демо-данные: demo/менеджеры, demo/1С, demo/результаты')
