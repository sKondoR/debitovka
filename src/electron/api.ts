import type { CompareView, ManualReports } from '../application/compare'
import type { SessionState } from '../application/session'
import type { SettingsEvent } from '../application/settings'
import type { LogLevel, Settings } from '../domain/types'

export interface LogLine {
  ts: string
  level: LogLevel
  text: string
}

/** Что окно может попросить у процесса Electron. Имя метода — имя канала IPC. Состояние сессии приходит только событием state. */
export interface AppApi {
  getSettings(): Promise<Settings>
  /** Правка из окна: изменённые поля верхнего уровня (application/settings.ts). */
  changeSettings(patch: Partial<Settings>): Promise<void>
  /** Курсы с сервиса на дату отчёта; force: false — только если их ещё нет на эту дату. */
  refreshRates(force: boolean): Promise<void>
  pickPath(kind: 'file' | 'folder'): Promise<string | null>
  /** Состояние сессии при открытии окна; дальше — событиями state. */
  sessionState(): Promise<SessionState>
  check(): Promise<void>
  approve(ids: string[]): Promise<void>
  /** Отменить проверку, которая ждёт одобрения: копии и письма не меняются. */
  cancelCheck(): Promise<void>
  build(): Promise<void>
  compare(manual: ManualReports, mark: boolean): Promise<CompareView>
  openLetter(id: string): Promise<'outlook' | 'clipboard'>
  openPath(path: string): Promise<void>
}

/** Что процесс сообщает окну сам: строки лога, события настроек, состояние сессии этапов. */
export interface AppEvents {
  log: LogLine
  settings: SettingsEvent
  state: SessionState
}

/** Мост в окне (window.app): запросы и подписка на события. Подписка возвращает отписку. */
export type Bridge = AppApi & { on<K extends keyof AppEvents>(event: K, cb: (value: AppEvents[K]) => void): () => void }

/** Каналы запросов. Record требует каждый метод AppApi ровно один раз: preload и main строятся по этому списку. */
const CHANNELS: Record<keyof AppApi, true> = {
  getSettings: true,
  changeSettings: true,
  refreshRates: true,
  pickPath: true,
  sessionState: true,
  check: true,
  approve: true,
  cancelCheck: true,
  build: true,
  compare: true,
  openLetter: true,
  openPath: true,
}

export const INVOKE = Object.keys(CHANNELS) as (keyof AppApi)[]
