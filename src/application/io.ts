import { stat } from 'node:fs/promises'
import type { Diagnostic, LogLevel } from '../domain/types'

/** Общее для сценариев application: лог, проверки путей, ошибки записи. */

export type Log = (level: LogLevel, text: string) => void

export const logAll = (log: Log, list: Diagnostic[]) => {
  for (const d of list) log(d.level, d.text)
}

export async function isDir(p: string) {
  try {
    return (await stat(p)).isDirectory()
  } catch {
    return false
  }
}

export async function isFile(p: string) {
  try {
    return (await stat(p)).isFile()
  } catch {
    return false
  }
}

/** Ошибка записи или удаления файла; файл, открытый в Excel, — понятным текстом. */
export function fileError(err: unknown, action: 'записать' | 'удалить', path: string): Error {
  const code = (err as NodeJS.ErrnoException).code
  return new Error(code === 'EBUSY' || code === 'EPERM' ? `Не удалось ${action} ${path}: файл открыт в Excel. Закройте его и повторите.` : `Не удалось ${action} ${path}: ${(err as Error).message}`)
}
