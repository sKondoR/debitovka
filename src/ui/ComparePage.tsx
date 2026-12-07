import { useState } from 'react'
import type { CompareView, ManualReports, ReportCompare } from '../application/compare'
import type { RowDiff, SheetCompare } from '../domain/compare'
import { compareSummary, showValue, withoutComputed } from '../domain/compare'
import type { ReportKey } from '../domain/results'
import { REPORTS, reportFileName } from '../domain/results'
import type { IsoDate, Settings } from '../domain/types'
import { colLetter, formatDate } from '../domain/values'
import { appApi, errorText, fileName } from './app-api'
import { Help } from './Help'
import { Icon } from './Icon'
import { InSlot } from './slots'

/** Сколько строк с различиями показывать на лист сразу: длинный список раскрывается кнопкой. */
const FIRST_ROWS = 300

/** Где строка в файлах: «строка 8», «строка 8 у приложения, 7 в вашем файле» или только в одном файле. */
function rowPlace(r: RowDiff): string {
  if (r.manualRow === null) return `строка ${r.appRow} есть только в отчёте приложения, в вашем файле её нет`
  if (r.appRow === null) return `строка ${r.manualRow} есть только в вашем файле, в отчёте приложения её нет`
  return r.appRow === r.manualRow ? `строка ${r.appRow}` : `строка ${r.appRow} у приложения, ${r.manualRow} в вашем файле`
}

/** Адрес ячейки в Excel: «J2». */
const cellRef = (col: number, row: number | null) => `${colLetter(col)}${row}`

function SheetDiff({ sheet, showComputed }: { sheet: SheetCompare; showComputed: boolean }) {
  const n = compareSummary([sheet])
  const [all, setAll] = useState(false)
  const rows = showComputed ? sheet.rows : withoutComputed(sheet.rows)
  const shown = all ? rows : rows.slice(0, FIRST_ROWS)
  return (
    <div className="group">
      <div className="row">
        <h3>Лист «{sheet.name}»</h3>
        <span className="chip">
          строк: приложение {sheet.appRows}, ваш файл {sheet.manualRows}
        </span>
        {n.cells > n.computed && <span className="chip chip-failed">правок в ячейках {n.cells - n.computed}</span>}
        {n.computed > 0 && <span className="chip">пересчёт формул {n.computed}</span>}
        {n.onlyApp > 0 && <span className="chip chip-paused">строк только у приложения {n.onlyApp}</span>}
        {n.onlyManual > 0 && <span className="chip chip-paused">строк только в вашем файле {n.onlyManual}</span>}
        {sheet.rows.length === 0 && <span className="chip chip-done">различий нет</span>}
      </div>
      {shown.length > 0 && (
        <table className="table compare-table">
          <thead>
            <tr>
              <th>Колонка</th>
              <th>Ячейка приложения</th>
              <th>Приложение</th>
              <th>Ячейка вашего файла</th>
              <th>Ваш файл</th>
            </tr>
          </thead>
          {/* Строка отчёта — группа: шапка с ключом и номерами строк, под ней её ячейки с различиями. */}
          {shown.map((r) => (
            <tbody key={`${r.appRow}-${r.manualRow}`} className={r.cells.length ? 'row-group' : 'row-group is-missing'}>
              <tr className="row-head">
                <td colSpan={5}>
                  <span className="row-label">{r.label}</span>
                  <span className="small muted">{rowPlace(r)}</span>
                </td>
              </tr>
              {r.cells.map((c) => (
                <tr key={c.col} className={c.computed ? 'is-computed' : undefined}>
                  <td>
                    {sheet.headers[c.col - 1] || '—'}
                    {c.computed && (
                      <span className="chip" title="Формула в обоих файлах: значение пересчитано из других ячеек.">
                        формула
                      </span>
                    )}
                  </td>
                  <td className="cell-ref">{cellRef(c.col, r.appRow)}</td>
                  <td>{showValue(c.app)}</td>
                  <td className="cell-ref">{cellRef(c.col, r.manualRow)}</td>
                  <td>{showValue(c.manual)}</td>
                </tr>
              ))}
            </tbody>
          ))}
        </table>
      )}
      {rows.length === 0 && sheet.rows.length > 0 && <p className="muted small">Правок нет: различия только в пересчёте формул. Чтобы их увидеть, включите «Показывать пересчёт формул».</p>}
      {shown.length < rows.length && (
        <p className="muted small">
          Показаны первые {FIRST_ROWS} строк из {rows.length}.{' '}
          <button className="link" onClick={() => setAll(true)}>
            Показать все
          </button>
        </p>
      )}
    </div>
  )
}

function ReportResult({ report, showComputed }: { report: ReportCompare; showComputed: boolean }) {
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
      {report.error !== undefined && <div className="error">{report.error}</div>}
      {report.result?.notes.map((note) => (
        <p className="warning small" key={note}>
          {note}
        </p>
      ))}
      {report.result?.sheets.map((s) => (
        <SheetDiff key={s.name} sheet={s} showComputed={showComputed} />
      ))}
    </section>
  )
}

/** Сверка отчётов приложения с отчётами, которые клиент собрал вручную. Не размонтируется: выбор файлов и итог живут, пока открыто окно. */
export function ComparePage(props: { settings: Settings; running: boolean; hidden: boolean }) {
  const s = props.settings
  const [manual, setManual] = useState<ManualReports>({})
  const [busy, setBusy] = useState<'compare' | 'mark' | null>(null)
  const [error, setError] = useState<string | null>(null)
  // Итог относится к выбранным файлам и дате отчёта: при смене даты он скрывается, при смене файла — сбрасывается.
  const [result, setResult] = useState<{ date: IsoDate; view: CompareView } | null>(null)
  const [showComputed, setShowComputed] = useState(false)
  const view = result?.date === s.reportDate ? result.view : null

  /** Выбор файла отчёта; null — не сверять этот отчёт. */
  const choose = (key: ReportKey, path: string | null) => {
    setManual({ ...manual, [key]: path ?? undefined })
    setResult(null)
  }
  const run = (mark: boolean) => {
    const date = s.reportDate
    setBusy(mark ? 'mark' : 'compare')
    setError(null)
    appApi()
      .compare(manual, mark)
      .then((next) => setResult({ date, view: next }))
      .catch((err: unknown) => {
        setError(errorText(err))
        // Неудачная сверка — старый итог больше не про эти файлы. Неудачная покраска итог не меняет.
        if (!mark) setResult(null)
      })
      .finally(() => setBusy(null))
  }
  const chosen = REPORTS.some((r) => manual[r.key])
  // Идёт этап или сверка (в том числе с другой вкладки): сверку не начать.
  const locked = busy !== null || props.running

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
              <span className="field-head">{r.title}</span>
              <span className="muted small">с отчётом приложения «{reportFileName(r, s.reportDate)}»</span>
              <div className="row">
                <input readOnly value={manual[r.key] ?? ''} placeholder="Файл не выбран — не сверяется" title={manual[r.key]} />
                <button
                  onClick={async () => {
                    const picked = await appApi().pickPath('file')
                    if (picked) choose(r.key, picked)
                  }}
                >
                  <Icon name="fileText" size={16} />
                  Выбрать
                </button>
                {manual[r.key] && (
                  <button className="icon-btn" title="Не сверять" aria-label={`Убрать файл ${r.title}`} onClick={() => choose(r.key, null)}>
                    <Icon name="x" size={16} />
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>
        <div className="row">
          <button className="primary" disabled={locked || !chosen} onClick={() => run(false)}>
            <Icon name={busy === 'compare' ? 'loader' : 'search'} size={16} />
            {busy === 'compare' ? 'Сверяю…' : 'Сверить'}
          </button>
          <button disabled={locked || !view} title={view ? '' : 'Сначала нажмите «Сверить»'} onClick={() => run(true)}>
            <Icon name={busy === 'mark' ? 'loader' : 'pencil'} size={16} />
            {busy === 'mark' ? 'Крашу…' : 'Покрасить различия в копиях'}
          </button>
          <Help topic="compare.mark" />
          {view && (
            <label className="check switch-label">
              <input type="checkbox" role="switch" className="switch" checked={showComputed} onChange={(e) => setShowComputed(e.target.checked)} />
              Показывать пересчёт формул
              <Help topic="compare.computed" />
            </label>
          )}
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
        <ReportResult key={r.title} report={r} showComputed={showComputed} />
      ))}
    </div>
  )
}
