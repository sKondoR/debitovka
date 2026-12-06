import { appendFile, mkdir } from 'node:fs/promises'
import { join } from 'node:path'
import { app, BrowserWindow, clipboard, ClipboardItem, dialog, ipcMain, net, shell } from 'electron'
import { createSession } from '../application/session'
import { resultsFolder } from '../application/stages'
import { loadRates } from '../application/rates'
import { startDay, todayIso } from '../domain/settings'
import type { IsoDate, Settings } from '../domain/types'
import { openOutlookDraft } from '../infra/outlook'
import { settingsStore } from '../infra/settings-store'
import type { LogLine } from './api'

// Русская локаль Chromium: поле даты показывает «05.12.2026», а не «12/05/2026».
app.commandLine.appendSwitch('lang', 'ru')

async function main() {
  await app.whenReady()
  const store = settingsStore(join(app.getPath('userData'), 'settings.json'))
  const saved = await store.load()
  let settings = startDay(saved, todayIso())
  if (settings !== saved) await store.save(settings)

  const win = new BrowserWindow({
    width: 1400,
    height: 900,
    title: 'Дебиторка',
    icon: join(__dirname, 'icon.png'),
    webPreferences: { preload: join(__dirname, 'preload.cjs'), contextIsolation: true, sandbox: true },
  })
  win.removeMenu()
  win.webContents.setWindowOpenHandler(({ url }) => {
    void shell.openExternal(url)
    return { action: 'deny' }
  })

  // Лог: на экран и в <результаты>/<дата>/лог.txt, если папка результатов задана.
  const log = (level: LogLine['level'], text: string) => {
    const line: LogLine = { ts: new Date().toISOString(), level, text }
    win.webContents.send('log', line)
    if (!settings.paths.resultsDir) return
    const folder = resultsFolder(settings)
    const stamp = new Date().toLocaleString('ru-RU')
    void mkdir(folder.dir, { recursive: true })
      .then(() => appendFile(folder.log, `${stamp} [${level}] ${text}\r\n`, 'utf8'))
      .catch(() => {})
  }
  /** Ошибку сценария — в лог и дальше в окно: окно покажет её у кнопки. */
  const guarded =
    <A extends unknown[], R>(fn: (...args: A) => Promise<R>) =>
    async (_e: unknown, ...args: A) => {
      try {
        return await fn(...args)
      } catch (err) {
        log('error', (err as Error).message)
        throw err
      }
    }

  // Сначала на диск: если запись не удалась, процесс не считает настройки сохранёнными.
  const saveSettings = async (s: Settings) => {
    await store.save(s)
    settings = s
  }
  const session = createSession({ get: () => settings, save: saveSettings }, log)

  ipcMain.handle('getSettings', () => settings)
  ipcMain.handle(
    'saveSettings',
    guarded(async (s: Settings) => {
      await saveSettings(s)
      return settings
    }),
  )
  ipcMain.handle('pickPath', async (_e, kind: 'file' | 'folder') => {
    const res = await dialog.showOpenDialog(win, kind === 'folder' ? { properties: ['openDirectory'] } : { properties: ['openFile'], filters: [{ name: 'Excel', extensions: ['xlsx'] }] })
    return res.canceled ? null : (res.filePaths[0] ?? null)
  })
  ipcMain.handle(
    'loadRates',
    // net.fetch идёт через сеть Chromium: берёт системный прокси, как браузер.
    guarded((url: string, date: IsoDate) => loadRates(url, date, (u, init) => net.fetch(u, init), log)),
  )
  ipcMain.handle('runCheck', guarded(session.check))
  ipcMain.handle('applyCheck', guarded(session.approve))
  ipcMain.handle('buildReports', guarded(session.build))
  ipcMain.handle('compareReports', guarded(session.compare))
  ipcMain.handle(
    'openLetter',
    guarded(async (id: string) => {
      const l = session.letter(id)
      if (!l) throw new Error('Письмо не найдено: повторите этап.')
      try {
        await openOutlookDraft({ to: l.email, subject: l.subject, html: l.html })
        log('info', `${l.managerName}: черновик письма открыт в Outlook.`)
        return 'outlook' as const
      } catch (err) {
        // Запасной путь: письмо в буфер обмена, пустое письмо с адресом и темой.
        await clipboard.write([new ClipboardItem({ 'text/html': l.html, 'text/plain': l.text })])
        await shell.openExternal(`mailto:${encodeURIComponent(l.email)}?subject=${encodeURIComponent(l.subject)}`)
        log('warn', `${l.managerName}: Outlook через COM недоступен (${(err as Error).message.split('\n')[0]}). Письмо скопировано в буфер обмена — вставьте его в тело письма (Ctrl+V).`)
        return 'clipboard' as const
      }
    }),
  )
  ipcMain.handle('openPath', async (_e, p: string) => {
    await shell.openPath(p)
  })

  await win.loadFile(join(__dirname, '..', 'ui', 'index.html'))
  app.on('window-all-closed', () => app.quit())
}

void main()
