import { useState } from 'react'
import type { CompareView, ManualReports, ReportCompare } from '../application/compare'
import type { SheetCompare } from '../domain/compare'
import { colLetter, compareSummary, showValue } from '../domain/compare'
import { resultNames } from '../domain/files'
import type { Settings } from '../domain/types'
import { formatDate } from '../domain/values'
import { appApi, errorText } from './app-api'
import { Help } from './Help'
import { Icon } from './Icon'
import { InSlot } from './slots'

/** Сколько строк с различиями показывать на лист: остальные видны в покрашенных копиях. */
const SHOW_ROWS = 300

const REPORTS: { key: keyof ManualReports; title: string; appName: (s: Settings) => string }[] = [
  { key: 'general', title: 'ОБЩАЯ', appName: (s) => resultNames(s.reportDate).general },
  { key: 'debt', title: 'ДЗ', appName: (s) => resultNames(s.reportDate).debt },
]

const fileName = (p: string) => p.split(/[\\/]/).pop() ?? p

function SheetDiff({ sheet }: { sheet: SheetCompare }) {
  const n = compareSummary([sheet])
  const shown = sheet.rows.slice(0, SHOW_ROWS)
  const column = (col: number) => [colLetter(col), sheet.headers[col - 1]].filter(Boolean).join(' · ')
  return (
    <div className="group">
      <div className="row">
        <h3>Лист «{sheet.name}»</h3>
        <span className="chip">
          строк: приложение {sheet.appRows}, ваш файл {sheet.manualRows}
        </span>
        {n.cells > 0 && <span className="chip chip-failed">ячеек с различиями {n.cells}</span>}
        {n.onlyApp > 0 && <span className="chip chip-paused">строк только у приложения {n.onlyApp}</span>}
        {n.onlyManual > 0 && <span className="chip chip-paused">строк только в вашем файле {n.onlyManual}</span>}
        {sheet.rows.length === 0 && <span className="chip chip-done">различий нет</span>}
      </div>
      {shown.length > 0 && (
        <table className="table compare-table">
          <thead>
            <tr>
              <th>Строка приложения</th>
              <th>Строка вашего файла</th>
              <th>Строка</th>
              <th>Колонка</th>
              <th>Приложение</th>
              <th>Ваш файл</th>
            </tr>
          </thead>
          <tbody>
            {shown.flatMap((r) =>
              r.cells.length === 0
                ? [
                    <tr key={`${r.appRow}-${r.manualRow}`} className="is-missing">
                      <td>{r.appRow ?? '—'}</td>
                      <td>{r.manualRow ?? '—'}</td>
                      <td>{r.label}</td>
                      <td colSpan={3}>{r.manualRow === null ? 'Строки нет в вашем файле' : 'Строки нет в отчёте приложения'}</td>
                    </tr>,
                  ]
                : r.cells.map((c) => (
                    <tr key={`${r.appRow}-${r.manualRow}-${c.col}`}>
                      <td>{r.appRow}</td>
                      <td>{r.manualRow}</td>
                      <td>{r.label}</td>
                      <td>{column(c.col)}</td>
                      <td>{showValue(c.app)}</td>
                      <td>{showValue(c.manual)}</td>
                    </tr>
                  )),
            )}
          </tbody>
        </table>
      )}
      {sheet.rows.length > SHOW_ROWS && (
        <p className="muted small">
          Показаны первые {SHOW_ROWS} строк из {sheet.rows.length}. Все различия видны в покрашенных копиях.
        </p>
      )}
    </div>
  )
}

function ReportResult({ report }: { report: ReportCompare }) {
  return (
    <section className="card">
      <div className="card-head">
        <div>
          <h2>{report.title}</h2>
          <p className="muted small">
            {fileName(report.appFile)} ↔ {fileName(report.manualFile)}
          </p>
        </div>
      </div>
      {report.result.notes.map((note) => (
        <p className="warning small" key={note}>
          {note}
        </p>
      ))}
      {report.result.sheets.map((s) => (
        <SheetDiff key={s.name} sheet={s} />
      ))}
    </section>
  )
}

/** Сверка отчётов приложения с отчётами, которые клиент собрал вручную. Не размонтируется: выбор файлов и итог живут, пока открыто окно. */
export function ComparePage(props: { settings: Settings; hidden: boolean }) {
  const s = props.settings
  const [manual, setManual] = useState<ManualReports>({ general: '', debt: '' })
  const [busy, setBusy] = useState<'compare' | 'mark' | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [view, setView] = useState<CompareView | null>(null)

  const run = (mark: boolean) => {
    setBusy(mark ? 'mark' : 'compare')
    setError(null)
    appApi()
      .compareReports(manual, mark)
      .then(setView)
      .catch((err: unknown) => setError(errorText(err)))
      .finally(() => setBusy(null))
  }
  const chosen = manual.general !== '' || manual.debt !== ''

  return (
    <div className="page" hidden={props.hidden}>
      {!props.hidden && (
        <InSlot to="head">
          <h1>Сверка</h1>
          <Help topic="page.compare" />
          <div className="page-sub">
            <span>
              <Icon name="coins" size={15} />
              Отчёт на {formatDate(s.reportDate)}
            </span>
          </div>
        </InSlot>
      )}

      <section className="card">
        <div className="card-head">
          <div className="row">
            <h2>Ваши отчёты</h2>
            <Help topic="compare.files" />
          </div>
        </div>
        <div className="form-grid">
          {REPORTS.map((r) => (
            <div className="field" key={r.key}>
              <span className="field-head">
                {r.title}
                <span className="muted small">с отчётом приложения «{r.appName(s)}»</span>
              </span>
              <div className="row">
                <input readOnly value={manual[r.key]} placeholder="Файл не выбран — не сверяется" title={manual[r.key]} />
                <button
                  onClick={async () => {
                    const picked = await appApi().pickPath('file')
                    if (picked) setManual({ ...manual, [r.key]: picked })
                  }}
                >
                  <Icon name="fileText" size={16} />
                  Выбрать
                </button>
                {manual[r.key] && (
                  <button className="icon-btn" title="Не сверять" aria-label={`Убрать файл ${r.title}`} onClick={() => setManual({ ...manual, [r.key]: '' })}>
                    <Icon name="x" size={16} />
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>
        <div className="row">
          <button className="primary" disabled={busy !== null || !chosen} onClick={() => run(false)}>
            <Icon name={busy === 'compare' ? 'loader' : 'search'} size={16} />
            {busy === 'compare' ? 'Сверяю…' : 'Сверить'}
          </button>
          <button disabled={busy !== null || !view} title={view ? '' : 'Сначала нажмите «Сверить»'} onClick={() => run(true)}>
            <Icon name={busy === 'mark' ? 'loader' : 'pencil'} size={16} />
            {busy === 'mark' ? 'Крашу…' : 'Покрасить различия в копиях'}
          </button>
          <Help topic="compare.mark" />
        </div>
        {error && <div className="error">{error}</div>}
        {view && view.files.length > 0 && (
          <ul className="file-list">
            {view.files.map((f) => (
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

      {view?.reports.map((r) => (
        <ReportResult key={r.title} report={r} />
      ))}
    </div>
  )
}
