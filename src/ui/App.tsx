import { useEffect, useRef, useState } from 'react'
import { needsRates, withLoadedRates } from '../domain/rates'
import { newMappings } from '../domain/settings'
import type { Mapping, Settings } from '../domain/types'
import { formatDate } from '../domain/values'
import { appApi, errorText } from './app-api'
import { ComparePage } from './ComparePage'
import { ConfigPage, type RatesLoad } from './ConfigPage'
import { Icon, type IconName } from './Icon'
import { ManagersPage } from './ManagersPage'
import { Slots } from './slots'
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
  const [settings, setSettings] = useState<Settings | null>(null)
  const [saveError, setSaveError] = useState<string | null>(null)
  const [ratesLoad, setRatesLoad] = useState<RatesLoad>({ busy: false, error: null })
  // Номер последнего запроса курсов: ответ на устаревший запрос не меняет состояние загрузки.
  const ratesReq = useRef(0)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  // Последняя версия настроек: отложенная запись берёт её, а не снимок на момент правки.
  const latest = useRef<Settings | null>(null)
  // Шапка и колонка вкладок — в раме вне прокрутки; страница выводит туда своё содержимое (slots.tsx).
  const [headSlot, setHeadSlot] = useState<HTMLElement | null>(null)
  const [tabsSlot, setTabsSlot] = useState<HTMLElement | null>(null)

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

  /** Курсы с сервиса на дату отчёта — в поля курсов. Ручные правки курсов сбрасываются. */
  const loadRates = (s: Settings) => {
    const req = ++ratesReq.current
    const date = s.reportDate
    setRatesLoad({ busy: true, error: null })
    appApi()
      .loadRates(s.ratesApi.url, date)
      .then((rates) => {
        const cur = latest.current!
        const next = withLoadedRates(cur, date, rates, new Date().toISOString())
        if (next !== cur) {
          latest.current = next
          setSettings(next)
          scheduleSave()
        }
        if (req === ratesReq.current) setRatesLoad({ busy: false, error: null })
      })
      .catch((err: unknown) => {
        if (req === ratesReq.current) setRatesLoad({ busy: false, error: errorText(err) })
      })
  }

  // При запуске курсы грузятся, если на дату отчёта их ещё нет (новый день).
  useEffect(() => {
    void appApi()
      .getSettings()
      .then((s) => {
        latest.current = s
        setSettings(s)
        if (needsRates(s)) loadRates(s)
      })
  }, [])

  /** Правка настроек: сразу на экране, на диск — через полсекунды после последней правки. Новая дата отчёта — новые курсы. */
  const change = (next: Settings) => {
    const dateChanged = latest.current?.reportDate !== next.reportDate
    latest.current = next
    setSettings(next)
    scheduleSave()
    if (dateChanged && needsRates(next)) loadRates(next)
  }

  /**
   * Одобрение дописало пары в память сопоставлений на диске. Добавляем их к своей копии,
   * чтобы следующая правка их не затёрла. Несохранённые правки памяти в окне остаются.
   */
  const addRemembered = (added: Mapping[]) => {
    const cur = latest.current
    if (!cur || !added.length) return
    latest.current = { ...cur, mappings: [...cur.mappings, ...newMappings(cur.mappings, added)] }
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
            <span className="side-card-value">{formatDate(settings.reportDate)}</span>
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
            {settings && page === 'config' && <ConfigPage settings={settings} onChange={change} ratesLoad={ratesLoad} onLoadRates={() => loadRates(settings)} />}
            {/* Задачи не размонтируются: результат проверки и лог живут, пока открыто окно. */}
            {settings && <TasksPage settings={settings} hidden={page !== 'tasks'} onOpenConfig={() => setPage('config')} onRemembered={addRemembered} />}
            {/* Сверка тоже не размонтируется: выбранные файлы и итог остаются при переходе по разделам. */}
            {settings && <ComparePage settings={settings} hidden={page !== 'compare'} />}
          </main>
        </Slots>
      </div>
    </div>
  )
}
