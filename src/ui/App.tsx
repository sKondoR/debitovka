import { useEffect, useRef, useState } from 'react'
import type { Mapping, Settings } from '../domain/types'
import { appApi, errorText } from './app-api'
import { ConfigPage } from './ConfigPage'
import { Icon, type IconName } from './Icon'
import { ManagersPage } from './ManagersPage'
import { Slots } from './slots'
import { TasksPage } from './TasksPage'

type Page = 'managers' | 'config' | 'tasks'

const PAGES: { key: Page; label: string; icon: IconName }[] = [
  { key: 'managers', label: 'Менеджеры', icon: 'users' },
  { key: 'config', label: 'Конфиг', icon: 'settings' },
  { key: 'tasks', label: 'Задачи и логи', icon: 'play' },
]

export function App() {
  const [page, setPage] = useState<Page>('tasks')
  const [settings, setSettings] = useState<Settings | null>(null)
  const [saveError, setSaveError] = useState<string | null>(null)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  // Последняя версия настроек: отложенная запись берёт её, а не снимок на момент правки.
  const latest = useRef<Settings | null>(null)
  // Шапка и колонка вкладок — в раме вне прокрутки; страница выводит туда своё содержимое (slots.tsx).
  const [headSlot, setHeadSlot] = useState<HTMLElement | null>(null)
  const [tabsSlot, setTabsSlot] = useState<HTMLElement | null>(null)

  useEffect(() => {
    void appApi()
      .getSettings()
      .then((s) => {
        latest.current = s
        setSettings(s)
      })
  }, [])

  const scheduleSave = () => {
    if (timer.current) clearTimeout(timer.current)
    timer.current = setTimeout(() => {
      timer.current = null
      appApi()
        .saveSettings(latest.current!)
        .then(() => setSaveError(null))
        .catch((err: unknown) => setSaveError(errorText(err)))
    }, 500)
  }

  /** Правка настроек: сразу на экране, на диск — через полсекунды после последней правки. */
  const change = (next: Settings) => {
    latest.current = next
    setSettings(next)
    scheduleSave()
  }

  /** Одобрение дописало память сопоставлений на диск: берём новый список, чтобы следующая правка его не затёрла. */
  const syncMappings = (mappings: Mapping[]) => {
    if (!latest.current) return
    latest.current = { ...latest.current, mappings }
    setSettings(latest.current)
    if (timer.current) scheduleSave()
  }

  return (
    <div className="layout">
      <div className="brand">
        <span className="brand-mark">
          <Icon name="table" size={20} />
        </span>
        <span className="brand-name">Дебиторка</span>
      </div>
      <header className="frame-head" ref={setHeadSlot} />
      <aside className="sidebar">
        <div className="nav-title">Разделы</div>
        {PAGES.map((p) => (
          <button key={p.key} className={`nav-item ${page === p.key ? 'active' : ''}`} onClick={() => setPage(p.key)}>
            <Icon name={p.icon} />
            {p.label}
          </button>
        ))}
        <div className="nav-spacer" />
        {settings && (
          <div className="side-card">
            <span className="muted">Дата отчёта</span>
            <span className="side-card-value">{settings.reportDate.split('-').reverse().join('.')}</span>
          </div>
        )}
      </aside>
      <nav className="frame-tabs" ref={setTabsSlot} aria-label="Разделы страницы" />

      <div className="workspace">
        <Slots value={{ head: headSlot, tabs: tabsSlot }}>
          <main className="main">
            {saveError && <div className="error page-error">Настройки не сохранены: {saveError}</div>}
            {!settings && <div className="page muted">Загрузка…</div>}
            {settings && page === 'managers' && <ManagersPage settings={settings} onChange={change} />}
            {settings && page === 'config' && <ConfigPage settings={settings} onChange={change} />}
            {/* Задачи не размонтируются: результат проверки и лог живут, пока открыто окно. */}
            {settings && <TasksPage settings={settings} hidden={page !== 'tasks'} onOpenConfig={() => setPage('config')} onMappings={syncMappings} />}
          </main>
        </Slots>
      </div>
    </div>
  )
}
