import { useEffect, useState } from 'react'
import type { SessionState } from '../application/session'
import { changedFields } from '../domain/settings'
import type { Settings } from '../domain/types'
import { formatDate } from '../domain/values'
import { appApi } from './app-api'
import { ComparePage } from './ComparePage'
import { ConfigPage, type RatesLoad } from './ConfigPage'
import { ConfirmHost } from './Confirm'
import { Icon, type IconName } from './Icon'
import { ManagersPage } from './ManagersPage'
import { Slots } from './slots'
import { useStoredFlag } from './stored-flag'
import { TasksPage } from './TasksPage'

type Page = 'managers' | 'config' | 'tasks' | 'compare'

const PAGES: { key: Page; label: string; icon: IconName }[] = [
  { key: 'managers', label: 'Менеджеры', icon: 'users' },
  { key: 'config', label: 'Конфиг', icon: 'settings' },
  { key: 'tasks', label: 'Задачи и логи', icon: 'play' },
  { key: 'compare', label: 'Сверка', icon: 'search' },
]

export function App() {
  const [page, setPage] = useState<Page>('tasks')
  const [sideCollapsed, toggleSide] = useStoredFlag('side-collapsed')
  // Настройки и состояние этапов ведёт процесс Electron (application/settings.ts, application/session.ts): окно их показывает.
  const [settings, setSettings] = useState<Settings | null>(null)
  const [saveError, setSaveError] = useState<string | null>(null)
  const [ratesLoad, setRatesLoad] = useState<RatesLoad>({ busy: false, error: null })
  const [session, setSession] = useState<SessionState>({ check: null, letters: [], reports: [], copies: false, running: false, canCheck: false, canBuild: false })
  // Шапка и колонка вкладок — в раме вне прокрутки; страница выводит туда своё содержимое (slots.tsx).
  const [headSlot, setHeadSlot] = useState<HTMLElement | null>(null)
  const [tabsSlot, setTabsSlot] = useState<HTMLElement | null>(null)

  // Подписка — до первого запроса: событие о курсах при запуске не потеряется. При запуске курсы грузятся, если на дату отчёта их ещё нет.
  useEffect(() => {
    const api = appApi()
    // Ответ на запрос состояния не затирает событие state, пришедшее раньше него.
    let stateEvent = false
    const off = [
      api.on('settings', (e) => {
        if (e.kind === 'patch') setSettings((cur) => cur && { ...cur, ...e.patch })
        else if (e.kind === 'saved') setSaveError(e.error)
        else setRatesLoad({ busy: e.busy, error: e.error })
      }),
      api.on('state', (st) => {
        stateEvent = true
        setSession(st)
      }),
    ]
    void api.getSettings().then((s) => {
      setSettings(s)
      void api.refreshRates(false)
    })
    void api.sessionState().then((st) => {
      if (!stateEvent) setSession(st)
    })
    return () => off.forEach((f) => f())
  }, [])

  /**
   * Правка настроек: только поля, которые изменила страница (next построен от показанных settings).
   * На экран — поверх последней копии: событие patch, пришедшее до перерисовки, не затирается.
   */
  const change = (next: Settings) => {
    if (!settings) return
    const patch = changedFields(settings, next)
    void appApi().changeSettings(patch)
    setSettings((cur) => cur && { ...cur, ...patch })
  }

  return (
    <div className={`layout ${sideCollapsed ? 'side-collapsed' : ''}`}>
      <div className="brand">
        <span className="brand-mark">
          <Icon name="table" size={20} />
        </span>
        <span className="brand-name">Дебиторка</span>
      </div>
      <header className="frame-head" ref={setHeadSlot} />
      {settings && (
        <div className="head-date">
          <span>Дата отчёта</span>
          <b>{formatDate(settings.reportDate)}</b>
        </div>
      )}
      <aside className="sidebar">
        <div className="nav-title">Разделы</div>
        {PAGES.map((p) => (
          <button key={p.key} className={`nav-item ${page === p.key ? 'active' : ''}`} title={sideCollapsed ? p.label : undefined} onClick={() => setPage(p.key)}>
            <Icon name={p.icon} />
            <span className="nav-label">{p.label}</span>
          </button>
        ))}
        <button
          className="nav-item side-toggle"
          aria-expanded={!sideCollapsed}
          title={sideCollapsed ? 'Развернуть меню' : 'Свернуть меню'}
          onClick={toggleSide}
        >
          <Icon name={sideCollapsed ? 'panelOpen' : 'panelClose'} />
          <span className="nav-label">Свернуть меню</span>
        </button>
      </aside>
      <nav className="frame-tabs" ref={setTabsSlot} aria-label="Разделы страницы" />

      <div className="workspace">
        <Slots value={{ head: headSlot, tabs: tabsSlot }}>
          <main className="main">
            {saveError && <div className="error page-error">Настройки не сохранены: {saveError}</div>}
            {!settings && <div className="page muted">Загрузка…</div>}
            {settings && page === 'managers' && <ManagersPage settings={settings} onChange={change} />}
            {settings && page === 'config' && <ConfigPage settings={settings} onChange={change} ratesLoad={ratesLoad} onLoadRates={() => void appApi().refreshRates(true)} />}
            {/* Задачи не размонтируются: результат проверки и лог живут, пока открыто окно. */}
            {settings && <TasksPage settings={settings} session={session} hidden={page !== 'tasks'} onOpenConfig={() => setPage('config')} />}
            {/* Сверка тоже не размонтируется: выбранные файлы и итог остаются при переходе по разделам. */}
            {settings && <ComparePage settings={settings} running={session.running} hidden={page !== 'compare'} />}
          </main>
        </Slots>
      </div>
      <ConfirmHost />
    </div>
  )
}
