import { mkdir, readdir, rm, stat } from 'node:fs/promises'
import type { ManagerEdit } from '../domain/check'
import type { Mark } from '../domain/compare'
import type { BookSheet, GridRow } from '../domain/types'
import type { ReportInput } from './xlsx'
import { readBook, readSheet, writeManagerCopy, writeMarked, writeReport } from './xlsx'

/**
 * Диск и книги Excel для сценариев. Ошибки идут как есть: понятный текст делает application/books.
 * Адаптеры: disk ниже — в приложении, application/test-disk — в тестах.
 */
export interface Disk {
  /** Имена файлов в папке. */
  list(dir: string): Promise<string[]>
  /** Что лежит по пути: папка, файл или ничего. */
  kind(path: string): Promise<'dir' | 'file' | null>
  readSheet(path: string): Promise<GridRow[]>
  readBook(path: string): Promise<BookSheet[]>
  writeCopy(src: string, dest: string, headerRow: number, edit: ManagerEdit): Promise<void>
  writeReport(input: ReportInput): Promise<void>
  writeMarked(src: string, dest: string, marks: Mark[], recalc: boolean): Promise<void>
  /** Папка со всеми родителями; есть — ничего не делает. */
  mkdir(dir: string): Promise<void>
  remove(path: string): Promise<void>
}

export const disk: Disk = {
  list: (dir) => readdir(dir),
  async kind(path) {
    try {
      const s = await stat(path)
      return s.isDirectory() ? 'dir' : s.isFile() ? 'file' : null
    } catch {
      return null
    }
  },
  readSheet,
  readBook,
  writeCopy: writeManagerCopy,
  writeReport,
  writeMarked,
  async mkdir(dir) {
    await mkdir(dir, { recursive: true })
  },
  remove: (path) => rm(path),
}
