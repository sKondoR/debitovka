import { contextBridge, ipcRenderer } from 'electron'
import type { AppApi, LogLine } from './api'

const api: AppApi = {
  getSettings: () => ipcRenderer.invoke('getSettings'),
  saveSettings: (s) => ipcRenderer.invoke('saveSettings', s),
  pickPath: (kind) => ipcRenderer.invoke('pickPath', kind),
  loadRates: (url, date) => ipcRenderer.invoke('loadRates', url, date),
  runCheck: () => ipcRenderer.invoke('runCheck'),
  applyCheck: (approved) => ipcRenderer.invoke('applyCheck', approved),
  buildReports: () => ipcRenderer.invoke('buildReports'),
  compareReports: (manual, mark) => ipcRenderer.invoke('compareReports', manual, mark),
  openLetter: (id) => ipcRenderer.invoke('openLetter', id),
  openPath: (path) => ipcRenderer.invoke('openPath', path),
  onLog: (cb) => {
    const listener = (_e: unknown, line: LogLine) => cb(line)
    ipcRenderer.on('log', listener)
    return () => ipcRenderer.off('log', listener)
  },
}

contextBridge.exposeInMainWorld('app', api)
