import { appendFile, mkdir } from 'node:fs/promises'
import { join } from 'node:path'
import { app, BrowserWindow, clipboard, ClipboardItem, dialog, ipcMain, net, shell } from 'electron'
import { createBooks } from '../application/books'
import { resultsFolder } from '../application/results'
import { createSession } from '../application/session'
import { createSettings } from '../application/settings'
import { todayIso } from '../domain/settings'
import { disk } from '../infra/disk'
import { openOutlookDraft } from '../infra/outlook'
import { settingsStore } from '../infra/settings-store'
import type { AppApi, AppEvents, LogLine } from './api'
import { INVOKE } from './api'

// Русская локаль Chromium: поле даты показывает «05.12.2026», а не «12/05/2026».
app.commandLine.appendSwitch('lang', 'ru')

/** Обработчик канала: те же аргументы и итог, что у метода AppApi, итог можно отдать и без Promise. */
type Handlers = { [K in keyof AppApi]: (...args: Parameters<AppApi[K]>) => ReturnType<AppApi[K]> | Awaited<ReturnType<AppApi[K]>> }

async function main() {
  await app.whenReady()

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
  const send = <K extends keyof AppEvents>(event: K, value: AppEvents[K]) => {
    if (!win.isDestroyed()) win.webContents.send(event, value)
  }

  // Лог: на экран и в лог.txt рядом с папкой результатов, если она задана.
  const log = (level: LogLine['level'], text: string) => {
    send('log', { ts: new Date().toISOString(), level, text })
    const s = settings.get()
    if (!s.paths.resultsDir) return
    const folder = resultsFolder(s)
    const stamp = new Date().toLocaleString('ru-RU')
    void mkdir(folder.root, { recursive: true })
      .then(() => appendFile(folder.log, `${stamp} [${level}] ${text}\r\n`, 'utf8'))
      .catch(() => {})
  }

  const settingsPath = join(app.getPath('userData'), 'settings.json')
  const settings = await createSettings({
    store: settingsStore(settingsPath),
    today: todayIso(),
    // net.fetch идёт через сеть Chromium: берёт системный прокси, как браузер.
    fetch: (url, init) => net.fetch(url, init),
    log,
    emit: (e) => send('settings', e),
  }).catch((err: unknown) => {
    // Без настроек окну нечего показать: текст ошибки — в окне сообщения, затем выход.
    dialog.showErrorBox('Дебиторка', `Не удалось прочитать или записать настройки ${settingsPath}: ${(err as Error).message}`)
    app.exit(1)
    throw err
  })
  const session = createSession({ settings, books: createBooks(disk), log, onState: (s) => send('state', s) })

  const handlers: Handlers = {
    getSettings: () => settings.get(),
    changeSettings(patch) {
      settings.change(patch)
      // Другая дата отчёта или папка результатов — другие отчёты на диске.
      if (patch.reportDate !== undefined || patch.paths !== undefined) session.refresh()
    },
    refreshRates: (force) => settings.refreshRates(force),
    async pickPath(kind) {
      const res = await dialog.showOpenDialog(win, kind === 'folder' ? { properties: ['openDirectory'] } : { properties: ['openFile'], filters: [{ name: 'Excel', extensions: ['xlsx'] }] })
      return res.canceled ? null : (res.filePaths[0] ?? null)
    },
    sessionState: session.state,
    check: session.check,
    approve: session.approve,
    cancelCheck: session.cancelCheck,
    build: session.build,
    compare: session.compare,
    async openLetter(id) {
      const l = session.letter(id)
      if (!l) throw new Error('Письмо не найдено: повторите этап.')
      try {
        await openOutlookDraft({ to: l.email, subject: l.subject, html: l.html })
        log('info', `${l.managerName}: черновик письма открыт в Outlook.`)
        return 'outlook'
      } catch (err) {
        // Запасной путь: письмо в буфер обмена, пустое письмо с адресом и темой.
        await clipboard.write([new ClipboardItem({ 'text/html': l.html, 'text/plain': l.text })])
        await shell.openExternal(`mailto:${encodeURIComponent(l.email)}?subject=${encodeURIComponent(l.subject)}`)
        log('warn', `${l.managerName}: Outlook через COM недоступен (${(err as Error).message.split('\n')[0]}). Письмо скопировано в буфер обмена — вставьте его в тело письма (Ctrl+V).`)
        return 'clipboard'
      }
    },
    async openPath(path) {
      await shell.openPath(path)
    },
  }
  // Ошибка запроса — в лог и дальше в окно: окно покажет её у кнопки (preload убирает префикс Electron).
  for (const name of INVOKE) {
    const fn = handlers[name] as (...args: unknown[]) => unknown
    ipcMain.handle(name, async (_e, ...args: unknown[]) => {
      try {
        return await fn(...args)
      } catch (err) {
        log('error', (err as Error).message)
        throw err
      }
    })
  }

  await win.loadFile(join(__dirname, '..', 'ui', 'index.html'))
  // Перед выходом — отложенная запись настроек.
  app.on('window-all-closed', () => void settings.flush().finally(() => app.quit()))
}

void main()
