import { basename, dirname, normalize, sep } from 'node:path'
import type { BookSheet, GridRow } from '../domain/types'
import type { Disk } from '../infra/disk'

/**
 * Диск в памяти для тестов сценариев. Листы и книги файлов заданы заранее, записи складываются в written.
 * fail(path, code) — операция с этим файлом бросит ошибку с кодом, как Node: EBUSY — файл открыт в Excel.
 * Пути сравниваются строками после normalize: строите их через join, без разделителя в конце; регистр важен.
 */
export function testDisk(files: Record<string, GridRow[] | BookSheet[]> = {}) {
  const content = new Map<string, GridRow[] | BookSheet[]>(Object.entries(files).map(([p, c]) => [normalize(p), c]))
  const written = new Map<string, unknown>()
  const dirs = new Set<string>()
  const failures = new Map<string, string>()

  const has = (p: string) => content.has(p) || written.has(p)
  const isDir = (p: string) => dirs.has(p) || [...content.keys(), ...written.keys()].some((f) => f.startsWith(p + sep))
  const check = (path: string) => {
    const code = failures.get(normalize(path))
    if (code) throw Object.assign(new Error(`${code}: операция не выполнена, '${path}'`), { code })
  }
  const get = (path: string) => {
    check(path)
    const c = content.get(normalize(path))
    if (!c) throw new Error(`ENOENT: нет файла '${path}'`)
    return c
  }
  const put = (path: string, what: unknown) => {
    check(path)
    if (!isDir(dirname(normalize(path)))) throw new Error(`ENOENT: нет папки '${dirname(path)}'`)
    written.set(normalize(path), what)
  }

  const disk: Disk = {
    list: async (dir) => [...new Set([...content.keys(), ...written.keys()])].filter((f) => dirname(f) === normalize(dir)).map((f) => basename(f)),
    kind: async (path) => (isDir(normalize(path)) ? 'dir' : has(normalize(path)) ? 'file' : null),
    readSheet: async (path) => get(path) as GridRow[],
    readBook: async (path) => get(path) as BookSheet[],
    writeCopy: async (src, dest, headerRow, edit) => put(dest, { src, headerRow, edit }),
    writeReport: async (input) => put(input.dest, input),
    writeMarked: async (src, dest, marks, recalc) => put(dest, { src, marks, recalc }),
    mkdir: async (dir) => {
      check(dir)
      for (let d = normalize(dir); d !== dirname(d); d = dirname(d)) dirs.add(d)
    },
    remove: async (path) => {
      check(path)
      content.delete(normalize(path))
      written.delete(normalize(path))
    },
  }
  return { disk, written: (path: string) => written.get(normalize(path)), fail: (path: string, code: string) => void failures.set(normalize(path), code) }
}
