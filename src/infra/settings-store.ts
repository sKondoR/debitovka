import { mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import { dirname } from 'node:path'
import { defaultSettings, mergeSettings } from '../domain/settings'
import type { Settings } from '../domain/types'

/** Настройки в одном JSON-файле. Запись через временный файл: сбой посреди записи не портит настройки. */
export function settingsStore(path: string) {
  return {
    async load(): Promise<Settings> {
      try {
        return mergeSettings(JSON.parse(await readFile(path, 'utf8')) as Partial<Settings>)
      } catch (err) {
        if ((err as NodeJS.ErrnoException).code === 'ENOENT') return defaultSettings()
        throw err
      }
    },
    async save(s: Settings) {
      await mkdir(dirname(path), { recursive: true })
      const tmp = `${path}.tmp`
      await writeFile(tmp, JSON.stringify(s, null, 2), 'utf8')
      await rename(tmp, path)
    },
  }
}
