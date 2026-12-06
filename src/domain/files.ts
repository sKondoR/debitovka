import type { IsoDate, Manager } from './types'
import { formatDate } from './values'

/** Без регистра, ё → е: так сравниваются фамилии и имена файлов. */
const fold = (s: string) => s.toLowerCase().replace(/ё/g, 'е')

/** Фамилия для сравнения: без пробелов по краям. */
const surnameKey = (s: string) => fold(s.trim())

/** Имя начинается с фамилии и дальше пробел, «_», «-», «.» или конец: «Иванов ДЗ 01.12.xlsx». */
export function startsWithSurname(fileName: string, surname: string) {
  const name = fold(fileName)
  const key = surnameKey(surname)
  return key !== '' && name.startsWith(key) && /^([\s._-]|$)/.test(name.slice(key.length))
}

/** Книги Excel среди имён файлов папки. «~$…» — временный файл, пока документ открыт в Excel. */
export const workbooks = (names: string[]) => names.filter((n) => n.toLowerCase().endsWith('.xlsx') && !n.startsWith('~$'))

/** Папка с книгами Excel: путь нужен только для сообщений. */
export interface Folder {
  dir: string
  names: string[]
}

/** Нет файла — предупреждение, несколько файлов — ошибка (docs/SPEC.md, 5.1). */
export type FileMatch = { ok: true; name: string } | { ok: false; level: 'warn' | 'error'; error: string }

/** Файл менеджера в папке по фамилии (docs/SPEC.md, 5.1). Дата в имени не проверяется. */
export function matchFile(folder: Folder, surname: string, what: string): FileMatch {
  const found = folder.names.filter((n) => startsWithSurname(n, surname))
  if (found.length === 0) return { ok: false, level: 'warn', error: `${what}: нет файла, имя которого начинается с «${surname}», в папке ${folder.dir}.` }
  if (found.length > 1) return { ok: false, level: 'error', error: `${what}: несколько файлов на фамилию «${surname}» (${found.join(', ')}). Оставьте в папке один.` }
  return { ok: true, name: found[0]! }
}

/** Файлы, для которых нет карточки менеджера. */
export const orphanFiles = (names: string[], managers: Manager[]) => names.filter((n) => !managers.some((m) => startsWithSurname(n, m.lastName)))

/** Карточки, чья фамилия уже есть выше в списке: их файлы не различить. Пустая фамилия — не повтор. */
export function duplicateSurnames(managers: Manager[]): Set<string> {
  const seen = new Set<string>()
  const dup = new Set<string>()
  for (const m of managers) {
    const key = surnameKey(m.lastName)
    if (!key) continue
    if (seen.has(key)) dup.add(m.id)
    seen.add(key)
  }
  return dup
}

/** Отчёты приложения: ключ (имя в resultNames, путь в stages.resultsFolder) и название для экрана и лога. */
export const REPORTS = [
  { key: 'general', title: 'ОБЩАЯ' },
  { key: 'debt', title: 'ДЗ' },
] as const

export type ReportKey = (typeof REPORTS)[number]['key']

/** Покрашенная копия в папке сверки: «приложение — ОБЩАЯ ДЗ 05.12.2026.xlsx», «вручную — <имя ручного файла>». */
export const compareCopyName = (side: 'app' | 'manual', fileName: string) => `${side === 'app' ? 'приложение' : 'вручную'} — ${fileName}`

/** Имена в папке результатов одной даты отчёта: папка <ДД.ММ.ГГГГ>, копии, отчёты ОБЩАЯ и ДЗ, сверка, лог. */
export function resultNames(reportDate: IsoDate) {
  const date = formatDate(reportDate)
  return { dir: date, copies: 'менеджеры', general: `ОБЩАЯ ДЗ ${date}.xlsx`, debt: `ДЗ ${date}.xlsx`, compare: 'сверка', log: 'лог.txt' }
}
