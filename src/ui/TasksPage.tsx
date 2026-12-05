import { useEffect, useRef, useState } from 'react'
import type { Notice, Proposal } from '../domain/check'
import type { Letter } from '../domain/letters'
import type { Settings } from '../domain/types'
import { formatDate } from '../domain/values'
import type { CheckView, LogLine } from '../electron/api'
import { appApi, errorText } from './app-api'
import { Help } from './Help'
import { Icon } from './Icon'
import { InSlot } from './slots'

const money = (n: number | null) => (n === null ? '—' : n.toLocaleString('ru-RU', { minimumFractionDigits: 2, maximumFractionDigits: 2 }))

const PROPOSAL_GROUPS: { kind: Proposal['kind']; title: string }[] = [
  { kind: 'column', title: 'Колонки' },
  { kind: 'firm', title: 'Названия фирм' },
  { kind: 'paid', title: 'Оплаченные заказы (задача 1) — удалить из файла' },
]

const NOTICE_GROUPS: { kinds: Notice['kind'][]; title: string }[] = [
  { kinds: ['dateInserted', 'dateReplaced', 'dateMissing1C'], title: 'Дата реализации (задача 2) — из 1С' },
  { kinds: ['duplicate'], title: 'Дубли номеров' },
  { kinds: ['repeat', 'repeatUnresolved'], title: 'Повторы в 1С' },
  { kinds: ['remembered', 'emptyNumber'], title: 'Прочее' },
]

const WARN_NOTICES = new Set<Notice['kind']>(['dateMissing1C', 'repeatUnresolved', 'dateReplaced', 'duplicate'])

function ProposalText({ p }: { p: Proposal }) {
  if (p.kind === 'column')
    return (
      <>
        {p.file === 'manager' ? 'Файл менеджера' : 'Выгрузка 1С'}: колонка «{p.from}» → «{p.to}»{p.required && <span className="muted"> (обязательная: без неё менеджер пропускается)</span>}
      </>
    )
  if (p.kind === 'firm')
    return (
      <>
        Заказ {p.number}: «{p.from}» → «{p.to}»
      </>
    )
  return (
    <>
      Заказ {p.number}, {p.customer}: {money(p.invoice)} {p.currency}, оплачено в 1С {p.payPct}%
    </>
  )
}

function Approval(props: { view: CheckView; busy: boolean; onApprove: (ids: string[]) => void }) {
  const all = props.view.managers.flatMap((m) => m.proposals.map((p) => p.id))
  const [checked, setChecked] = useState<Set<string>>(() => new Set(all))
  const toggle = (id: string, on: boolean) => {
    const next = new Set(checked)
    if (on) next.add(id)
    else next.delete(id)
    setChecked(next)
  }

  return (
    <section className="card">
      <div className="card-head">
        <div className="row">
          <h2>Экран одобрения</h2>
          <Help topic="tasks.approval" />
        </div>
        <div className="row">
          <button onClick={() => setChecked(new Set(all))}>Отметить все</button>
          <button onClick={() => setChecked(new Set())}>Снять все</button>
          <button className="primary" disabled={props.busy} onClick={() => props.onApprove([...checked])}>
            <Icon name="check" size={16} />
            Одобрить выбранное ({checked.size} из {all.length})
          </button>
        </div>
      </div>
      {props.view.managers.length === 0 && <p className="notice">Проверять нечего: ни один менеджер не прошёл проверку. Смотрите лог.</p>}
      {props.view.managers.map((m) => (
        <details className="manager-block" key={m.managerId} open>
          <summary>
            <span className="manager-name">{m.managerName}</span>
            <span className="chip">предложений {m.proposals.length}</span>
            {m.missingCount > 0 && <span className="chip chip-paused">не включено заказов {m.missingCount}</span>}
            {m.greyCount > 0 && <span className="chip">серых строк 1С {m.greyCount}</span>}
          </summary>
          {PROPOSAL_GROUPS.map((g) => {
            const items = m.proposals.filter((p) => p.kind === g.kind)
            if (!items.length) return null
            return (
              <div className="group" key={g.kind}>
                <h3>{g.title}</h3>
                <ul className="check-list">
                  {items.map((p) => (
                    <li key={p.id}>
                      <label className="check">
                        <input type="checkbox" checked={checked.has(p.id)} onChange={(e) => toggle(p.id, e.target.checked)} />
                        <span>
                          <ProposalText p={p} />
                        </span>
                      </label>
                    </li>
                  ))}
                </ul>
              </div>
            )
          })}
          {NOTICE_GROUPS.map((g) => {
            const items = m.notices.filter((n) => g.kinds.includes(n.kind))
            if (!items.length) return null
            return (
              <div className="group" key={g.title}>
                <h3>{g.title}</h3>
                <ul className="notice-list">
                  {items.map((n, i) => (
                    <li key={i} className={WARN_NOTICES.has(n.kind) ? 'is-warn' : ''}>
                      {n.text}
                    </li>
                  ))}
                </ul>
              </div>
            )
          })}
          {m.missingCount > 0 && <p className="muted small">Заказы, которых нет у менеджера (задача 3), пойдут в письмо. В файл менеджера они не добавляются.</p>}
        </details>
      ))}
    </section>
  )
}

function LetterRow({ letter }: { letter: Letter }) {
  const [open, setOpen] = useState(false)
  const [state, setState] = useState<string | null>(null)
  return (
    <li className="letter">
      <div className="letter-head">
        <span className={`chip ${letter.stage === 'A' ? 'chip-running' : 'chip-paused'}`}>{letter.stage === 'A' ? 'Проверка' : 'Дата оплаты'}</span>
        <span className="letter-name">{letter.managerName}</span>
        <span className="muted small">{letter.email || 'email не указан'}</span>
        <span className="letter-actions">
          {state && <span className="small muted">{state}</span>}
          <button className="link" onClick={() => setOpen(!open)}>
            {open ? 'Скрыть' : 'Показать'}
          </button>
          <button
            disabled={!letter.email}
            title={letter.email ? '' : 'Укажите email на вкладке «Менеджеры» и повторите этап'}
            onClick={async () => {
              setState('Открываю…')
              try {
                const how = await appApi().openLetter(letter.id)
                setState(how === 'outlook' ? 'Черновик открыт в Outlook' : 'Скопировано: вставьте в письмо (Ctrl+V)')
              } catch (err) {
                setState(errorText(err))
              }
            }}
          >
            <Icon name="mail" size={16} />
            Открыть в Outlook
          </button>
        </span>
      </div>
      {open && (
        <div className="letter-preview">
          <div className="small muted">Тема: {letter.subject}</div>
          {/* HTML собирает renderLetter: весь текст в нём экранирован. */}
          <div className="letter-body" dangerouslySetInnerHTML={{ __html: letter.html }} />
        </div>
      )}
    </li>
  )
}

function LogPanel(props: { lines: LogLine[]; onClear: () => void }) {
  const bottom = useRef<HTMLDivElement>(null)
  // Тело в скобках: эффект не должен ничего возвращать.
  useEffect(() => {
    bottom.current?.scrollIntoView({ block: 'end' })
  }, [props.lines])
  return (
    <section className="log in-page">
      <div className="log-head">
        <span className="log-title">
          <span className="log-title-icon">
            <Icon name="activity" />
          </span>
          Лог
          <Help topic="liveLog" />
        </span>
        <div className="log-jobs" />
        <button className="log-toggle" title="Очистить экран лога (файл лога не меняется)" aria-label="Очистить лог" onClick={props.onClear}>
          <Icon name="x" />
        </button>
      </div>
      <div className="log-body">
        {props.lines.length === 0 && <div className="muted">Событий пока нет.</div>}
        {props.lines.map((l, i) => (
          <div key={i} className={`log-line lvl-${l.level}`}>
            <span className="muted">{new Date(l.ts).toLocaleTimeString('ru-RU')}</span> {l.text}
          </div>
        ))}
        <div ref={bottom} />
      </div>
    </section>
  )
}

export function TasksPage(props: { settings: Settings; hidden: boolean; onOpenConfig: () => void }) {
  const [lines, setLines] = useState<LogLine[]>([])
  const [busy, setBusy] = useState<'check' | 'apply' | 'build' | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [view, setView] = useState<CheckView | null>(null)
  const [checkRun, setCheckRun] = useState(0)
  const [letters, setLetters] = useState<Letter[]>([])
  const [files, setFiles] = useState<string[]>([])

  useEffect(() => appApi().onLog((l) => setLines((prev) => [...prev, l].slice(-2000))), [])

  const run = async <T,>(kind: 'check' | 'apply' | 'build', fn: () => Promise<T>): Promise<T | null> => {
    setBusy(kind)
    setError(null)
    try {
      return await fn()
    } catch (err) {
      setError(errorText(err))
      return null
    } finally {
      setBusy(null)
    }
  }

  const s = props.settings
  const ratesMissing = Object.values(s.rates).some((v) => v === null)

  return (
    <div className="page" hidden={props.hidden}>
      {!props.hidden && (
        <InSlot to="head">
          <h1>Задачи и логи</h1>
          <Help topic="page.tasks" />
          <div className="page-sub">
            <span>
              <Icon name="coins" size={15} />
              Отчёт на {formatDate(s.reportDate)}
            </span>
          </div>
        </InSlot>
      )}

      <div className="stage-grid">
        <section className="card stage">
          <div className="card-head">
            <div className="row">
              <span className="stage-n">1</span>
              <h2>Проверка по 1С</h2>
              <Help topic="tasks.check" />
            </div>
          </div>
          <ul className="stage-steps">
            <li>Находит файл каждого менеджера и его выгрузку 1С по фамилии.</li>
            <li>Находит заказы, оплаченные на 100% и больше, и предлагает удалить их из файла менеджера.</li>
            <li>Ставит дату последней реализации из 1С у отгруженных заказов.</li>
            <li>Находит отгруженные, но не оплаченные заказы 1С, которых нет у менеджера.</li>
            <li>Сверяет названия фирм и колонок с 1С, ищет повторы номеров.</li>
            <li>Пропускает серые строки 1С.</li>
            <li>Показывает экран одобрения. После одобрения сохраняет исправленные копии и готовит письма.</li>
            <li>Сбрасывает второй этап: удаляет собранные ОБЩАЯ и ДЗ за дату отчёта.</li>
          </ul>
          <button
            className="primary"
            disabled={busy !== null}
            onClick={async () => {
              if (files.length && !confirm('Новая проверка удалит собранные отчёты ОБЩАЯ и ДЗ. После проверки их нужно собрать заново. Продолжить?')) return
              const v = await run('check', () => appApi().runCheck())
              if (v) {
                // Этап 2 сброшен в процессе Electron: убираем его файлы и письма с экрана.
                setFiles([])
                setLetters((prev) => prev.filter((l) => l.stage !== 'B'))
                setView(v)
                setCheckRun((n) => n + 1)
              }
            }}
          >
            <Icon name={busy === 'check' ? 'loader' : 'play'} size={16} />
            {busy === 'check' ? 'Проверяю…' : 'Проверить файлы менеджеров'}
          </button>
        </section>

        <section className="card stage">
          <div className="card-head">
            <div className="row">
              <span className="stage-n">2</span>
              <h2>Отчёты ОБЩАЯ и ДЗ</h2>
              <Help topic="tasks.build" />
            </div>
          </div>
          <ul className="stage-steps">
            <li>Читает исправленные копии файлов менеджеров. Перед сборкой внесите в них ответы менеджеров.</li>
            <li>Собирает ОБЩАЯ: блоки менеджеров по алфавиту, ИТОГО по валютам, ВСЕГО, курсы на дату отчёта.</li>
            <li>Собирает ДЗ: отгруженные заказы с просроченной или пустой датой оплаты (план), по дате реализации.</li>
            <li>Заполняет лист «ЗАКАЗЧИКИ ИТОГО ДЗ» в обоих файлах.</li>
            <li>Готовит письма менеджерам с запросом новой даты оплаты.</li>
          </ul>
          {ratesMissing && (
            <p className="warning small">
              Заполните курсы на дату отчёта.{' '}
              <button className="link" onClick={props.onOpenConfig}>
                Открыть конфиг
              </button>
            </p>
          )}
          <button
            className="primary"
            disabled={busy !== null}
            onClick={async () => {
              const res = await run('build', () => appApi().buildReports())
              if (res) {
                setFiles(res.files)
                setLetters((prev) => [...prev.filter((l) => l.stage !== 'B'), ...res.letters])
              }
            }}
          >
            <Icon name={busy === 'build' ? 'loader' : 'table'} size={16} />
            {busy === 'build' ? 'Собираю…' : 'Собрать отчёты'}
          </button>
          {files.length > 0 && (
            <ul className="file-list">
              {files.map((f) => (
                <li key={f}>
                  <button className="link" onClick={() => void appApi().openPath(f)}>
                    <Icon name="fileText" size={15} />
                    {f.split(/[\\/]/).pop()}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>

      {error && <div className="error">{error}</div>}

      {view && (
        <Approval
          key={checkRun}
          view={view}
          busy={busy !== null}
          onApprove={async (ids) => {
            const res = await run('apply', () => appApi().applyCheck(ids))
            if (res) {
              setView(null)
              setLetters((prev) => [...prev.filter((l) => l.stage !== 'A'), ...res])
            }
          }}
        />
      )}

      <section className="card">
        <div className="card-head">
          <div className="row">
            <h2>Письма</h2>
            <Help topic="tasks.letters" />
          </div>
          <span className="muted small">Писем: {letters.length}</span>
        </div>
        {letters.length === 0 ? <p className="muted">Письма появятся после этапа проверки или сборки отчётов.</p> : <ul className="letters">{letters.map((l) => <LetterRow key={l.id} letter={l} />)}</ul>}
      </section>

      <LogPanel lines={lines} onClear={() => setLines([])} />
    </div>
  )
}
