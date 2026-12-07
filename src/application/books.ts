import { dirname } from 'node:path'
import type { ManagerEdit } from '../domain/check'
import type { Mark } from '../domain/compare'
import type { Folder } from '../domain/files'
import { workbooks } from '../domain/files'
import type { BookSheet, GridRow } from '../domain/types'
import type { Disk } from '../infra/disk'
import type { ReportInput } from '../infra/xlsx'

export type Books = ReturnType<typeof createBooks>

/**
 * Книги Excel для сценариев этапов и сверки: папки и шаблоны из настроек, чтение, запись и удаление.
 * Все ошибки — одним набором текстов: не указано, не найдено, не удалось прочитать, файл открыт в Excel.
 * Запись сама создаёт папку назначения.
 */
export function createBooks(disk: Disk) {
  /** Ошибка записи или удаления. Файл занят (EBUSY) или есть, но не даётся (EPERM), — он открыт в Excel. Нет прав на папку — общим текстом. */
  const fileError = async (err: unknown, action: 'записать' | 'удалить', path: string) => {
    const code = (err as NodeJS.ErrnoException).code
    const open = code === 'EBUSY' || (code === 'EPERM' && (await disk.kind(path)) === 'file')
    return new Error(open ? `Не удалось ${action} ${path}: файл открыт в Excel. Закройте его и повторите.` : `Не удалось ${action} ${path}: ${(err as Error).message}`)
  }
  const read = async <T>(path: string, fn: (path: string) => Promise<T>): Promise<T> => {
    try {
      return await fn(path)
    } catch (err) {
      throw new Error(`Не удалось прочитать ${path}: ${(err as Error).message}`)
    }
  }
  const write = async (dest: string, fn: () => Promise<void>) => {
    try {
      await disk.mkdir(dirname(dest))
      await fn()
    } catch (err) {
      throw await fileError(err, 'записать', dest)
    }
  }

  return {
    /** Папка из настроек: what — «папка выгрузок 1С». Не указана или не найдена — ошибка. */
    async requireDir(path: string, what: string) {
      if (!path) throw new Error(`Не указана ${what} (вкладка «Конфиг»).`)
      if ((await disk.kind(path)) !== 'dir') throw new Error(`${what} не найдена: ${path}`)
    },
    /** Файл из настроек: what — «шаблон ОБЩАЯ». Не указан или не найден — ошибка. */
    async requireFile(path: string, what: string) {
      if (!path) throw new Error(`Не указан ${what} (вкладка «Конфиг»).`)
      if ((await disk.kind(path)) !== 'file') throw new Error(`Не найден ${what}: ${path}`)
    },
    exists: async (path: string) => (await disk.kind(path)) === 'file',
    isDir: async (path: string) => (await disk.kind(path)) === 'dir',
    /** Книги Excel в папке. Какой файл чей, решает domain (matchFile). */
    folder: (dir: string): Promise<Folder> => read(dir, async (p) => ({ dir: p, names: workbooks(await disk.list(p)) })),
    readSheet: (path: string): Promise<GridRow[]> => read(path, disk.readSheet),
    readBook: (path: string): Promise<BookSheet[]> => read(path, disk.readBook),
    writeCopy: (src: string, dest: string, headerRow: number, edit: ManagerEdit) => write(dest, () => disk.writeCopy(src, dest, headerRow, edit)),
    writeReport: (input: ReportInput) => write(input.dest, () => disk.writeReport(input)),
    writeMarked: (src: string, dest: string, marks: Mark[], recalc: boolean) => write(dest, () => disk.writeMarked(src, dest, marks, recalc)),
    async remove(path: string) {
      try {
        await disk.remove(path)
      } catch (err) {
        throw await fileError(err, 'удалить', path)
      }
    },
  }
}
