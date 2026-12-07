import { contextBridge, ipcRenderer } from 'electron'
import type { AppApi, Bridge } from './api'
import { INVOKE } from './api'

/** Ошибка канала — текстом обработчика, без служебного префикса Electron. */
const invoke = (name: keyof AppApi) => (...args: unknown[]) =>
  ipcRenderer.invoke(name, ...args).catch((err: Error) => {
    throw new Error(err.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, ''))
  })

const on: Bridge['on'] = (event, cb) => {
  const listener = (_e: unknown, value: Parameters<typeof cb>[0]) => cb(value)
  ipcRenderer.on(event, listener)
  return () => void ipcRenderer.off(event, listener)
}

const bridge = { ...(Object.fromEntries(INVOKE.map((name) => [name, invoke(name)])) as unknown as AppApi), on } satisfies Bridge

contextBridge.exposeInMainWorld('app', bridge)
