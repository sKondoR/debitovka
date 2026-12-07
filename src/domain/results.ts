import type { Layout } from './report'
import { DEBT, GENERAL } from './report'
import type { IsoDate, Settings } from './types'
import { formatDate } from './values'

/**
 * Отчёты приложения: ключ, название для экрана и лога, имя файла, шаблон в настройках и раскладка первого листа.
 * Этап B пишет, сброс этапа B удаляет, сверка сравнивает отчёты по этому списку: новый отчёт — новая запись.
 */
export const REPORTS = [
  { key: 'general', title: 'ОБЩАЯ', file: (date: string) => `ОБЩАЯ ДЗ ${date}.xlsx`, template: 'templateGeneral', layout: GENERAL },
  { key: 'debt', title: 'ДЗ', file: (date: string) => `ДЗ ${date}.xlsx`, template: 'templateDebt', layout: DEBT },
] as const satisfies readonly { key: string; title: string; file: (date: string) => string; template: keyof Settings['paths']; layout: Layout }[]

export type Report = (typeof REPORTS)[number]
export type ReportKey = Report['key']

/** Имя файла отчёта на дату отчёта: «ОБЩАЯ ДЗ 05.12.2026.xlsx». */
export const reportFileName = (r: Report, reportDate: IsoDate) => r.file(formatDate(reportDate))

/** Имена рядом с папкой результатов (уровнем выше): копии, сверка, лог. В самой папке — только отчёты REPORTS. Папок по датам нет. */
export const RESULT_NAMES = { copies: 'менеджеры исправленные', compare: 'сверка', log: 'лог.txt' }

/** Покрашенная копия в папке сверки: «приложение — ОБЩАЯ ДЗ 05.12.2026.xlsx», «вручную — <имя ручного файла>». */
export const compareCopyName = (side: 'app' | 'manual', fileName: string) => `${side === 'app' ? 'приложение' : 'вручную'} — ${fileName}`
