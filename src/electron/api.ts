import type { Notice, Proposal } from '../domain/check'
import type { Letter } from '../domain/letters'
import type { Settings } from '../domain/types'

/** Итог проверки этапа A для экрана одобрения. */
export interface CheckView {
  managers: {
    managerId: string
    managerName: string
    proposals: Proposal[]
    notices: Notice[]
    missingCount: number
    greyCount: number
  }[]
}

export interface LogLine {
  ts: string
  level: 'info' | 'warn' | 'error' | 'done'
  text: string
}

/** Что окно может попросить у процесса Electron (preload кладёт это в window.app). */
export interface AppApi {
  getSettings(): Promise<Settings>
  saveSettings(s: Settings): Promise<Settings>
  pickPath(kind: 'file' | 'folder'): Promise<string | null>
  runCheck(): Promise<CheckView>
  applyCheck(approved: string[]): Promise<Letter[]>
  buildReports(): Promise<{ letters: Letter[]; files: string[] }>
  openLetter(id: string): Promise<'outlook' | 'clipboard'>
  openPath(path: string): Promise<void>
  onLog(cb: (line: LogLine) => void): () => void
}
