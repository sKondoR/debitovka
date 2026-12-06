import type { IsoDate, Manager } from './types'
import { formatDate } from './values'

/** Фамилия для сравнения: без регистра и пробелов по краям, ё → е. */
export const surnameKey = (s: string) => s.trim().toLowerCase().replace(/ё/g, 'е')

/** Имя начинается с фамилии и дальше пробел, «_», «-», «.» или конец: «Иванов ДЗ 01.12.xlsx». */
export function startsWithSurname(fileName: string, surname: string) {
  const name = fileName.toLowerCase().replace(/ё/g, 'е')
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

export type FileMatch = { ok: true; name: string } | { ok: false; error: string }

/** Файл менеджера в папке по фамилии (docs/SPEC.md, 5.1). Дата в имени не проверяется. */
export function matchFile(folder: Folder, surname: string, what: string): FileMatch {
  const found = folder.names.filter((n) => startsWithSurname(n, surname))
  if (found.length === 0) return { ok: false, error: `${what}: нет файла, имя которого начинается с «${surname}», в папке ${folder.dir}.` }
  if (found.length > 1) return { ok: false, error: `${what}: несколько файлов на фамилию «${surname}» (${found.join(', ')}). Оставьте в папке один.` }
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

/** Имена в папке результатов одной даты отчёта: папка <ДД.ММ.ГГГГ>, копии, отчёты ОБЩАЯ и ДЗ, лог. */
export function resultNames(reportDate: IsoDate) {
  const date = formatDate(reportDate)
  return { dir: date, copies: 'менеджеры', general: `ОБЩАЯ ДЗ ${date}.xlsx`, debt: `ДЗ ${date}.xlsx`, log: 'лог.txt' }
}
