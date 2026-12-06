import type { CompareView, ManualReports } from '../application/compare'
import type { SessionState } from '../application/session'
import type { IsoDate, LogLevel, Rates, Settings } from '../domain/types'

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
  /** Курсы с сервиса на дату: url — адрес из конфига с подстановкой {дата}. */
  loadRates(url: string, date: IsoDate): Promise<Rates>
  runCheck(): Promise<SessionState>
  applyCheck(approved: string[]): Promise<SessionState>
  buildReports(): Promise<SessionState>
  compareReports(manual: ManualReports, mark: boolean): Promise<CompareView>
  openLetter(id: string): Promise<'outlook' | 'clipboard'>
  openPath(path: string): Promise<void>
  onLog(cb: (line: LogLine) => void): () => void
}
