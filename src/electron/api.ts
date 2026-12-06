import type { SessionState } from '../application/session'
import type { Settings } from '../domain/types'

export interface LogLine {
  ts: string
  level: 'info' | 'warn' | 'error' | 'done'
  text: string
}

/** Что окно может попросить у процесса Electron (preload кладёт это в window.app). Этапы возвращают состояние сессии. */
export interface AppApi {
  getSettings(): Promise<Settings>
  saveSettings(s: Settings): Promise<Settings>
  pickPath(kind: 'file' | 'folder'): Promise<string | null>
  runCheck(): Promise<SessionState>
  applyCheck(approved: string[]): Promise<SessionState>
  buildReports(): Promise<SessionState>
  openLetter(id: string): Promise<'outlook' | 'clipboard'>
  openPath(path: string): Promise<void>
  onLog(cb: (line: LogLine) => void): () => void
}
