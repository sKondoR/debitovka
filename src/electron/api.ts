import type { CompareView, ManualReports } from '../application/compare'
import type { SessionState } from '../application/session'
import type { LogLevel, Settings } from '../domain/types'

export interface LogLine {
  ts: string
  level: LogLevel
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
  compareReports(manual: ManualReports, mark: boolean): Promise<CompareView>
  openLetter(id: string): Promise<'outlook' | 'clipboard'>
  openPath(path: string): Promise<void>
  onLog(cb: (line: LogLine) => void): () => void
}
