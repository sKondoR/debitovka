import { useEffect, useRef, useState } from 'react'
import type { CheckView, SessionState } from '../application/session'
import type { Notice, Proposal } from '../domain/check'
import type { Letter } from '../domain/letters'
import { missingRates } from '../domain/settings'
import type { Settings } from '../domain/types'
import { formatDate } from '../domain/values'
import type { LogLine } from '../electron/api'
import { appApi, errorText, fileName } from './app-api'
import { askConfirm, type ConfirmNote } from './Confirm'
import { Help } from './Help'
import { Icon } from './Icon'
import { InSlot } from './slots'
import { useStoredFlag } from './stored-flag'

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

function Approval(props: { view: CheckView; busy: boolean; onApprove: (ids: string[]) => void; onCancel: () => void }) {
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
          <button disabled={props.busy} title="Закрыть экран одобрения без изменений: копии и письма останутся прежними" onClick={props.onCancel}>
            Отменить проверку
          </button>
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
                          {p.text}
                          {p.kind === 'column' && p.required && <span className="muted"> (обязательная: без неё менеджер пропускается)</span>}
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
                    <li key={i} className={n.level === 'warn' ? 'is-warn' : ''}>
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
            onClick={() => {
              setState('Открываю…')
              appApi()
                .openLetter(letter.id)
                .then((how) => setState(how === 'outlook' ? 'Черновик открыт в Outlook' : 'Скопировано: вставьте в письмо (Ctrl+V)'))
                .catch((err: unknown) => setState(errorText(err)))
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
  const [collapsed, toggleCollapsed] = useStoredFlag('log-collapsed')
  const bottom = useRef<HTMLDivElement>(null)
  // Тело в скобках: эффект не должен ничего возвращать.
  // Свёрнутый лог не прокручиваем; при разворачивании эффект сработает и покажет последние строки.
  useEffect(() => {
    if (!collapsed) bottom.current?.scrollIntoView({ block: 'end' })
  }, [props.lines, collapsed])
  return (
    <section className={`log in-page ${collapsed ? 'collapsed' : ''}`}>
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
        <button
          className="log-toggle"
          aria-expanded={!collapsed}
          aria-label={collapsed ? 'Развернуть лог' : 'Свернуть лог'}
          title={collapsed ? 'Развернуть лог' : 'Свернуть лог'}
          onClick={toggleCollapsed}
        >
          <Icon name={collapsed ? 'chevronUp' : 'chevronDown'} />
        </button>
      </div>
      <div className="log-body" hidden={collapsed}>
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

/** Состояние этапов ведёт сессия в процессе Electron (application/session.ts): страница только показывает его. */
export function TasksPage(props: { settings: Settings; session: SessionState; hidden: boolean; onOpenConfig: () => void }) {
  const [lines, setLines] = useState<LogLine[]>([])
  const [busy, setBusy] = useState<'check' | 'apply' | 'build' | null>(null)
  const [error, setError] = useState<string | null>(null)
  const { check: view, letters, reports } = props.session
  // Идёт этап или сверка (в том числе с другой вкладки): новый не начать.
  const locked = busy !== null || props.session.running
  const { canCheck, canBuild } = props.session

  useEffect(() => appApi().on('log', (l) => setLines((prev) => [...prev, l].slice(-2000))), [])

  /** Запрос этапа; состояние приходит событием state. */
  const run = (kind: 'check' | 'apply' | 'build', fn: () => Promise<void>) => {
    setBusy(kind)
    setError(null)
    void fn()
      .catch((err: unknown) => setError(errorText(err)))
      .finally(() => setBusy(null))
  }

  const s = props.settings
  const ratesMissing = missingRates(s.rates).length > 0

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
            disabled={locked || !canCheck}
            title={canCheck ? '' : 'Сначала одобрите выбранное на экране одобрения'}
            onClick={async () => {
              // Повторная проверка: после одобрения копии перепишутся из исходных файлов, отчёты удаляются сразу.
              const losses: ConfirmNote[] = []
              if (props.session.copies) losses.push({ danger: true, text: 'После одобрения приложение перепишет исправленные копии файлов менеджеров. Правки, которые вы внесли в копии вручную по ответам менеджеров, пропадут.' })
              if (reports.length) losses.push({ danger: true, text: 'Собранные отчёты будут удалены. После проверки их нужно собрать заново.', files: reports.map((r) => fileName(r)) })
              if (losses.length && !(await askConfirm({ title: 'Проверить файлы менеджеров заново?', notes: losses, ok: 'Проверить заново' }))) return
              run('check', () => appApi().check())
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
              <h2>Отчёты ОБЩАЯ ДЗ и ДЗ</h2>
              <Help topic="tasks.build" />
            </div>
          </div>
          <ul className="stage-steps">
            <li>Читает исправленные копии файлов менеджеров. Перед сборкой внесите в них ответы менеджеров.</li>
            <li>Собирает ОБЩАЯ: блоки менеджеров по алфавиту, ИТОГО по валютам, ВСЕГО, курсы на дату отчёта.</li>
            <li>Собирает ДЗ: отгруженные заказы с датой платежа (1С) не позже даты отчёта или без неё, по дате реализации.</li>
            <li>Заполняет лист «ЗАКАЗЧИКИ ИТОГО ДЗ» в обоих файлах.</li>
            <li>Готовит письма менеджерам: новая дата оплаты (план) и пустая дата платежа (1С).</li>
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
            disabled={locked || !canBuild}
            title={canBuild ? '' : 'Сначала выполните шаг 1: проверьте файлы менеджеров и одобрите исправления'}
            onClick={async () => {
              // Отчёты строятся только из копий: сначала ответы менеджеров на письма проверки должны быть в копиях.
              const notes: ConfirmNote[] = [
                { text: 'Вы получили от менеджеров все ответы на вопросы по их файлам и внесли их в исправленные копии в папке «менеджеры исправленные»? Приложение берёт данные для отчётов только из этих копий. Ответ, которого нет в копии, в отчёт не попадёт.' },
              ]
              if (reports.length) notes.push({ danger: true, text: 'Сборка заменит отчёты в папке результатов:', files: reports.map((r) => fileName(r)) })
              if (!(await askConfirm({ title: 'Собрать отчёты?', notes, ok: 'Собрать отчёты' }))) return
              run('build', () => appApi().build())
            }}
          >
            <Icon name={busy === 'build' ? 'loader' : 'table'} size={16} />
            {busy === 'build' ? 'Собираю…' : 'Собрать отчёты'}
          </button>
          {reports.length > 0 && (
            <ul className="file-list">
              {reports.map((f) => (
                <li key={f}>
                  <button className="link" onClick={() => void appApi().openPath(f)}>
                    <Icon name="fileText" size={15} />
                    {fileName(f)}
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
          key={view.run}
          view={view}
          busy={locked}
          onApprove={(ids) => run('apply', () => appApi().approve(ids))}
          onCancel={() => void appApi().cancelCheck().catch((err: unknown) => setError(errorText(err)))}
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
