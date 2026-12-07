import { useId } from 'react'
import { createPortal } from 'react-dom'
import { HELP, type FlowFolder, type HelpTopic } from './help-texts'
import { Icon } from './Icon'

/**
 * Значок справки «?» и окно поверх экрана (popover браузера: закрывается кликом мимо и Esc).
 * Окно выносится в body: внутри <label> клик по тексту справки иначе фокусировал бы поле.
 */
export function Help({ topic }: { topic: HelpTopic }) {
  const id = useId()
  const h = HELP[topic]
  return (
    <>
      <button type="button" className="help-btn" popoverTarget={id} aria-label={`Справка: ${h.title}`} title="Справка">
        <Icon name="help" size={16} />
      </button>
      {createPortal(
        <div id={id} popover="auto" className="help-pop" role="dialog" aria-label={h.title}>
          <div className="help-head">
            <h3>{h.title}</h3>
            <button type="button" className="icon-btn" popoverTarget={id} popoverTargetAction="hide" aria-label="Закрыть справку">
              <Icon name="x" size={16} />
            </button>
          </div>
          {h.flow && (
            <div className="help-flow" role="img" aria-label={`${h.flow.from.map((f) => f.title).join(' и ')} → ${h.flow.to.title}`}>
              <div className="help-flow-from">
                {h.flow.from.map((f) => (
                  <Folder key={f.title} folder={f} />
                ))}
              </div>
              <div className="help-flow-via">
                <span aria-hidden="true">↓</span>
                {h.flow.via}
              </div>
              <Folder folder={h.flow.to} result />
            </div>
          )}
          <h4>Зачем</h4>
          <p>{h.why}</p>
          <h4>Как заполнять</h4>
          <ul>
            {h.how.map((line) => (
              <li key={line}>{line}</li>
            ))}
          </ul>
          {h.example && (
            <p className="help-example">
              <span>Пример</span>
              {h.example}
            </p>
          )}
        </div>,
        document.body,
      )}
    </>
  )
}

function Folder({ folder, result }: { folder: FlowFolder; result?: boolean }) {
  return (
    <div className={result ? 'help-folder result' : 'help-folder'}>
      <Icon name="folder" size={16} />
      <div>
        <b>{folder.title}</b>
        {folder.note && <span>{folder.note}</span>}
        {folder.files?.map((f) => (
          <span key={f} className="help-file">
            <Icon name="table" size={14} />
            {f}
          </span>
        ))}
      </div>
    </div>
  )
}
