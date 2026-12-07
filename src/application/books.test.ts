import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import type { ReportInput } from '../infra/xlsx'
import { createBooks } from './books'
import { testDisk } from './test-disk'

const ROOT = join('/', 'data')

describe('книги Excel для сценариев', () => {
  it('папки и файлы из настроек: не указано и не найдено — разными текстами', async () => {
    const books = createBooks(testDisk({ [join(ROOT, 'in', 'a.xlsx')]: [] }).disk)
    await expect(books.requireDir('', 'папка выгрузок 1С')).rejects.toThrow('Не указана папка выгрузок 1С (вкладка «Конфиг»).')
    await expect(books.requireDir(join(ROOT, 'нет'), 'папка выгрузок 1С')).rejects.toThrow(`папка выгрузок 1С не найдена: ${join(ROOT, 'нет')}`)
    await expect(books.requireDir(join(ROOT, 'in'), 'папка')).resolves.toBeUndefined()
    await expect(books.requireFile('', 'шаблон ДЗ')).rejects.toThrow('Не указан шаблон ДЗ (вкладка «Конфиг»).')
    // Папка вместо файла — тоже «не найден».
    await expect(books.requireFile(join(ROOT, 'in'), 'шаблон ДЗ')).rejects.toThrow(`Не найден шаблон ДЗ: ${join(ROOT, 'in')}`)
  })

  it('папка: только книги Excel, без временных файлов Excel', async () => {
    const dir = join(ROOT, 'in')
    const books = createBooks(testDisk({ [join(dir, 'a.xlsx')]: [], [join(dir, '~$a.xlsx')]: [], [join(dir, 'b.txt')]: [] }).disk)
    expect(await books.folder(dir)).toEqual({ dir, names: ['a.xlsx'] })
  })

  it('чтение: ошибка с путём файла', async () => {
    const t = testDisk({ [join(ROOT, 'a.xlsx')]: [] })
    t.fail(join(ROOT, 'a.xlsx'), 'EACCES')
    await expect(createBooks(t.disk).readSheet(join(ROOT, 'a.xlsx'))).rejects.toThrow(`Не удалось прочитать ${join(ROOT, 'a.xlsx')}: EACCES`)
  })

  it('запись создаёт папку назначения; файл, открытый в Excel, — понятным текстом', async () => {
    const t = testDisk()
    const books = createBooks(t.disk)
    const dest = join(ROOT, 'out', '05.12.2026', 'ДЗ.xlsx')
    const input = { dest } as ReportInput
    await books.writeReport(input)
    expect(t.written(dest)).toBe(input)
    t.fail(dest, 'EBUSY')
    await expect(books.writeReport(input)).rejects.toThrow(`Не удалось записать ${dest}: файл открыт в Excel. Закройте его и повторите.`)
    await expect(books.remove(dest)).rejects.toThrow(`Не удалось удалить ${dest}: файл открыт в Excel.`)
    t.fail(dest, 'ENOSPC')
    await expect(books.writeReport(input)).rejects.toThrow(`Не удалось записать ${dest}: ENOSPC`)
    // Нет прав на папку (файла ещё нет) — не «файл открыт в Excel».
    const other = join(ROOT, 'ro', 'ДЗ.xlsx')
    t.fail(join(ROOT, 'ro'), 'EPERM')
    await expect(books.writeReport({ dest: other } as ReportInput)).rejects.toThrow(`Не удалось записать ${other}: EPERM`)
  })
})
