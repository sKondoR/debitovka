import { contextBridge, ipcRenderer } from 'electron'
import type { AppApi, Bridge, Reply } from './api'
import { INVOKE } from './api'

const invoke = (name: keyof AppApi) => async (...args: unknown[]) => {
  const reply = (await ipcRenderer.invoke(name, ...args)) as Reply<unknown>
  if (!reply.ok) throw new Error(reply.error)
  return reply.value
}

const on: Bridge['on'] = (event, cb) => {
  const listener = (_e: unknown, value: Parameters<typeof cb>[0]) => cb(value)
  ipcRenderer.on(event, listener)
  return () => void ipcRenderer.off(event, listener)
}

const bridge = { ...(Object.fromEntries(INVOKE.map((name) => [name, invoke(name)])) as unknown as AppApi), on } satisfies Bridge

contextBridge.exposeInMainWorld('app', bridge)
