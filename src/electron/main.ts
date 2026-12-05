import { appendFile, mkdir } from 'node:fs/promises'
import { join } from 'node:path'
import { app, BrowserWindow, clipboard, ClipboardItem, dialog, ipcMain, shell } from 'electron'
import type { Prepared } from '../application/stages'
import { applyCheck, buildReports, resetReports, runCheck, runDir } from '../application/stages'
import type { Letter } from '../domain/letters'
import type { Mapping, Settings } from '../domain/types'
import { openOutlookDraft } from '../infra/outlook'
import { settingsStore } from '../infra/settings-store'
import type { CheckView, LogLine } from './api'

// Русская локаль Chromium: поле даты показывает «05.12.2026», а не «12/05/2026».
app.commandLine.appendSwitch('lang', 'ru')

async function main() {
  await app.whenReady()
  const store = settingsStore(join(app.getPath('userData'), 'settings.json'))
  let settings = await store.load()
  let prepared: Prepared[] = []
  const letters = new Map<string, Letter>()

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
    const dir = runDir(settings)
    const stamp = new Date().toLocaleString('ru-RU')
    void mkdir(dir, { recursive: true })
      .then(() => appendFile(join(dir, 'лог.txt'), `${stamp} [${level}] ${text}\r\n`, 'utf8'))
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

  ipcMain.handle('getSettings', () => settings)
  ipcMain.handle(
    'saveSettings',
    guarded(async (s: Settings) => {
      settings = s
      await store.save(s)
      return settings
    }),
  )
  ipcMain.handle('pickPath', async (_e, kind: 'file' | 'folder') => {
    const res = await dialog.showOpenDialog(win, kind === 'folder' ? { properties: ['openDirectory'] } : { properties: ['openFile'], filters: [{ name: 'Excel', extensions: ['xlsx'] }] })
    return res.canceled ? null : (res.filePaths[0] ?? null)
  })
  ipcMain.handle(
    'runCheck',
    guarded(async (): Promise<CheckView> => {
      const next = await runCheck(settings, log)
      // Новая проверка сбрасывает этап 2: отчёты и письма о дате оплаты строятся заново.
      // Сброс — после удачной проверки: при ошибке проверки отчёты остаются.
      await resetReports(settings, log)
      for (const [k, l] of letters) if (l.stage === 'B') letters.delete(k)
      prepared = next
      return {
        managers: prepared.map((p) => ({
          managerId: p.manager.id,
          managerName: p.check.managerName,
          proposals: p.check.proposals,
          notices: p.check.notices,
          missingCount: p.check.missing.length,
          greyCount: p.check.grey.length,
        })),
      }
    }),
  )
  ipcMain.handle(
    'applyCheck',
    guarded(async (approved: string[]) => {
      if (prepared.length === 0) throw new Error('Сначала нажмите «Проверить файлы менеджеров».')
      const res = await applyCheck(prepared, new Set(approved), settings, log)
      prepared = []
      for (const [k, l] of letters) if (l.stage === 'A') letters.delete(k)
      for (const l of res.letters) letters.set(l.id, l)
      if (settings.rules.rememberMappings && res.remember.length) {
        const known = (m: Mapping) => settings.mappings.some((x) => x.kind === m.kind && x.from === m.from && x.to === m.to)
        settings = { ...settings, mappings: [...settings.mappings, ...res.remember.filter((m) => !known(m))] }
        await store.save(settings)
        log('info', `Запомнено сопоставлений: ${res.remember.length}.`)
      }
      return res.letters
    }),
  )
  ipcMain.handle(
    'buildReports',
    guarded(async () => {
      const res = await buildReports(settings, log)
      for (const [k, l] of letters) if (l.stage === 'B') letters.delete(k)
      for (const l of res.letters) letters.set(l.id, l)
      return res
    }),
  )
  ipcMain.handle(
    'openLetter',
    guarded(async (id: string) => {
      const l = letters.get(id)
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
