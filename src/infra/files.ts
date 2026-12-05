import { readdir } from 'node:fs/promises'
import { join } from 'node:path'

export type FindResult = { ok: true; path: string; name: string } | { ok: false; error: string }

/** Имя начинается с фамилии и дальше пробел, «_», «-», «.» или конец: «Иванов ДЗ 01.12.xlsx». */
export const startsWithSurname = (fileName: string, surname: string) => {
  const name = fileName.toLowerCase().replace(/ё/g, 'е')
  const key = surname.trim().toLowerCase().replace(/ё/g, 'е')
  return key !== '' && name.startsWith(key) && /^([\s._-]|$)/.test(name.slice(key.length))
}

export async function xlsxFiles(dir: string): Promise<string[]> {
  const names = await readdir(dir)
  // «~$…» — временный файл, пока документ открыт в Excel.
  return names.filter((n) => n.toLowerCase().endsWith('.xlsx') && !n.startsWith('~$'))
}

/** Файл менеджера в папке по фамилии. Дата в имени не проверяется. */
export async function findBySurname(dir: string, surname: string, what: string): Promise<FindResult> {
  const found = (await xlsxFiles(dir)).filter((n) => startsWithSurname(n, surname))
  if (found.length === 0) return { ok: false, error: `${what}: нет файла, имя которого начинается с «${surname}», в папке ${dir}.` }
  if (found.length > 1) return { ok: false, error: `${what}: несколько файлов на фамилию «${surname}» (${found.join(', ')}). Оставьте в папке один.` }
  return { ok: true, path: join(dir, found[0]!), name: found[0]! }
}
