import type { AppApi } from '../electron/api'

declare global {
  interface Window {
    app: AppApi
  }
}

/** Мост к процессу Electron (src/electron/preload.ts). */
export const appApi = (): AppApi => window.app

/** Текст ошибки IPC без служебного префикса Electron. */
export const errorText = (err: unknown) => String((err as Error)?.message ?? err).replace(/^Error invoking remote method '[^']+': (Error: )?/, '')
