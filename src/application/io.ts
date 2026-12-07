import type { Diagnostic, LogLevel } from '../domain/types'

/** Лог сценариев application: на экран и в файл лога (electron/main.ts). */
export type Log = (level: LogLevel, text: string) => void

export const logAll = (log: Log, list: Diagnostic[]) => {
  for (const d of list) log(d.level, d.text)
}
