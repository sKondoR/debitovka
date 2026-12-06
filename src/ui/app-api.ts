import type { Bridge } from '../electron/api'

declare global {
  interface Window {
    app: Bridge
  }
}

/** Мост к процессу Electron (src/electron/preload.ts). */
export const appApi = (): Bridge => window.app

/** Имя файла без папки: «C:\out\ДЗ.xlsx» → «ДЗ.xlsx». */
export const fileName = (path: string) => path.split(/[\\/]/).pop() ?? path

/** Текст ошибки запроса: preload уже убрал служебный префикс Electron. */
export const errorText = (err: unknown) => String((err as Error)?.message ?? err)
