import { useState } from 'react'
import { DEFAULT_LETTERS, SECTION_TITLES } from '../domain/letters'
import type { Currency, SectionKey, Settings } from '../domain/types'
import { CURRENCIES } from '../domain/types'
import { num } from '../domain/values'
import { appApi } from './app-api'
import { Help } from './Help'
import type { HelpTopic } from './help-texts'
import { Icon, type IconName } from './Icon'
import { InSlot } from './slots'

type Tab = 'paths' | 'rates' | 'rules' | 'letters'

const TABS: { key: Tab; label: string; icon: IconName; help: HelpTopic }[] = [
  { key: 'paths', label: 'Пути', icon: 'folder', help: 'config.paths' },
  { key: 'rates', label: 'Курсы и дата', icon: 'coins', help: 'config.rates' },
  { key: 'rules', label: 'Правила', icon: 'sliders', help: 'config.rules' },
  { key: 'letters', label: 'Шаблоны писем', icon: 'mail', help: 'config.letters' },
]

type Props = { settings: Settings; onChange: (s: Settings) => void }

export function ConfigPage(props: Props) {
  const [tab, setTab] = useState<Tab>('paths')
  const current = TABS.find((t) => t.key === tab)!
  const s = props.settings
  const pathsFilled = Object.values(s.paths).filter(Boolean).length
  const ratesFilled = Object.values(s.rates).filter((v) => v !== null).length

  const state: Record<Tab, string> = {
    paths: `${pathsFilled} из 5`,
    rates: `курсов ${ratesFilled} из 3`,
    rules: s.rules.rememberMappings ? 'память вкл.' : 'память выкл.',
    letters: 'шаблонов 7',
  }

  return (
    <div className="page settings">
      <InSlot to="head">
        <h1>Конфиг</h1>
        <Help topic="page.config" />
      </InSlot>
      <InSlot to="tabs">
        {TABS.map((t) => (
          <button key={t.key} aria-current={tab === t.key} className={`vtab ${tab === t.key ? 'active' : ''}`} onClick={() => setTab(t.key)}>
            <Icon name={t.icon} size={18} />
            <span>{t.label}</span>
            <span className="tab-state">{state[t.key]}</span>
          </button>
        ))}
      </InSlot>

      <section className="card">
        <div className="card-head">
          <div className="row">
            <h2>{current.label}</h2>
            <Help topic={current.help} />
          </div>
        </div>
        {tab === 'paths' && <Paths {...props} />}
        {tab === 'rates' && <Rates {...props} />}
        {tab === 'rules' && <Rules {...props} />}
        {tab === 'letters' && <Letters {...props} />}
      </section>
    </div>
  )
}

const PATHS: { key: keyof Settings['paths']; label: string; kind: 'file' | 'folder'; help: HelpTopic }[] = [
  { key: 'templateGeneral', label: 'Шаблон ОБЩАЯ', kind: 'file', help: 'paths.templateGeneral' },
  { key: 'templateDebt', label: 'Шаблон ДЗ', kind: 'file', help: 'paths.templateDebt' },
  { key: 'managersDir', label: 'Папка файлов менеджеров', kind: 'folder', help: 'paths.managersDir' },
  { key: 'oneCDir', label: 'Папка выгрузок 1С', kind: 'folder', help: 'paths.oneCDir' },
  { key: 'resultsDir', label: 'Папка результатов', kind: 'folder', help: 'paths.resultsDir' },
]

function Paths({ settings, onChange }: Props) {
  return (
    <div className="form-grid">
      {PATHS.map((p) => (
        <div className="field" key={p.key}>
          <span className="field-head">
            {p.label} <Help topic={p.help} />
          </span>
          <div className="row">
            <input readOnly value={settings.paths[p.key]} placeholder={p.kind === 'file' ? 'Файл не выбран' : 'Папка не выбрана'} title={settings.paths[p.key]} />
            <button
              onClick={async () => {
                const picked = await appApi().pickPath(p.kind)
                if (picked) onChange({ ...settings, paths: { ...settings.paths, [p.key]: picked } })
              }}
            >
              <Icon name={p.kind === 'file' ? 'fileText' : 'folder'} size={16} />
              Выбрать
            </button>
            {settings.paths[p.key] && p.kind === 'folder' && (
              <button className="icon-btn" title="Открыть папку" aria-label={`Открыть: ${p.label}`} onClick={() => void appApi().openPath(settings.paths[p.key])}>
                <Icon name="arrowUpRight" size={16} />
              </button>
            )}
          </div>
        </div>
      ))}
    </div>
  )
}

/** Числовое поле с запятой: строку держим отдельно, иначе «82,» стёрлось бы при наборе. */
function NumberInput(props: { value: number | null; onChange: (v: number | null) => void; placeholder?: string; label: string }) {
  const [textValue, setText] = useState(props.value === null ? '' : String(props.value).replace('.', ','))
  const bad = textValue.trim() !== '' && num(textValue) === null
  return (
    <input
      className="narrow-input"
      inputMode="decimal"
      aria-label={props.label}
      aria-invalid={bad}
      value={textValue}
      placeholder={props.placeholder}
      onChange={(e) => {
        setText(e.target.value)
        const v = num(e.target.value)
        if (e.target.value.trim() === '' || v !== null) props.onChange(v)
      }}
    />
  )
}

const RATE_LABELS = { USD: 'Доллар США', EUR: 'Евро', CNY: 'Юань' } as const

function Rates({ settings, onChange }: Props) {
  return (
    <div className="form-grid">
      <div className="field">
        <span className="field-head">
          Дата отчёта <Help topic="rates.reportDate" />
        </span>
        <div className="row">
          <input type="date" className="date-input" value={settings.reportDate} onChange={(e) => e.target.value && onChange({ ...settings, reportDate: e.target.value })} />
        </div>
      </div>
      <div className="field">
        <span className="field-head">
          Курсы ЦБ РФ <Help topic="rates.values" />
        </span>
        <div className="rates">
          {(['USD', 'EUR', 'CNY'] as const).map((c) => (
            <label key={c} className="inline-field">
              <span className="rate-code">{c}</span>
              <NumberInput label={RATE_LABELS[c]} value={settings.rates[c]} placeholder="0,0000" onChange={(v) => onChange({ ...settings, rates: { ...settings.rates, [c]: v } })} />
              <span className="muted small">{RATE_LABELS[c]}</span>
            </label>
          ))}
        </div>
      </div>
      {Object.values(settings.rates).some((v) => v === null) && <p className="warning">Не все курсы заполнены: формулы с пустым курсом дадут 0.</p>}
    </div>
  )
}

const hex = (s: string) => `#${s.replace('#', '').padStart(6, '0').slice(-6)}`
const CURRENCY_NAMES: Record<Currency, string> = { RUB: 'Рубли', USD: 'USD', EUR: 'EUR', CNY: 'CNY' }

function Rules({ settings, onChange }: Props) {
  const rules = settings.rules
  const setRules = (patch: Partial<Settings['rules']>) => onChange({ ...settings, rules: { ...rules, ...patch } })
  const validGrey = /^#?[0-9a-f]{6}$/i.test(rules.greyFont)
  return (
    <div className="form-grid">
      <div className="field">
        <span className="field-head">
          Порог копеек <Help topic="rules.kopeck" />
        </span>
        <div className="row">
          <NumberInput label="Порог копеек" value={rules.kopeckThreshold} onChange={(v) => v !== null && setRules({ kopeckThreshold: v })} />
        </div>
      </div>
      <div className="field">
        <span className="field-head">
          Цвет серой строки 1С <Help topic="rules.grey" />
        </span>
        <div className="row">
          <span className="swatch" style={{ background: validGrey ? hex(rules.greyFont) : 'transparent' }} />
          <input className="narrow-input" value={rules.greyFont} aria-invalid={!validGrey} onChange={(e) => setRules({ greyFont: e.target.value.replace('#', '').toUpperCase() })} />
          {!validGrey && <span className="small error-text">Нужен код из 6 знаков, например A0A0A4.</span>}
        </div>
      </div>
      <div className="field">
        <span className="field-head">
          Цвета валют <Help topic="rules.fills" />
        </span>
        <div className="rates">
          {CURRENCIES.map((c) => (
            <label key={c} className="inline-field">
              <span className="rate-code">{CURRENCY_NAMES[c]}</span>
              <input
                type="color"
                className="color-input"
                value={rules.currencyFill[c] ? hex(rules.currencyFill[c]) : '#ffffff'}
                onChange={(e) => setRules({ currencyFill: { ...rules.currencyFill, [c]: e.target.value.slice(1).toUpperCase() } })}
              />
              {rules.currencyFill[c] ? (
                <button className="link small" onClick={() => setRules({ currencyFill: { ...rules.currencyFill, [c]: '' } })}>
                  без заливки
                </button>
              ) : (
                <span className="muted small">без заливки</span>
              )}
            </label>
          ))}
        </div>
      </div>
      <div className="field">
        <span className="field-head">
          Память сопоставлений <Help topic="rules.memory" />
        </span>
        <div className="memory">
          <label className="check">
            <input type="checkbox" checked={rules.rememberMappings} onChange={(e) => setRules({ rememberMappings: e.target.checked })} />
            {rules.rememberMappings ? 'Включена: одобренные пары запоминаются' : 'Выключена'}
          </label>
          {settings.mappings.length > 0 ? (
            <table className="table">
              <thead>
                <tr>
                  <th>Что</th>
                  <th>У менеджера</th>
                  <th>Как в 1С</th>
                  <th aria-label="Действия" />
                </tr>
              </thead>
              <tbody>
                {settings.mappings.map((m, i) => (
                  <tr key={`${m.kind}-${m.from}-${m.to}`}>
                    <td>{m.kind === 'firm' ? 'Фирма' : 'Колонка'}</td>
                    <td>{m.from}</td>
                    <td>{m.to}</td>
                    <td>
                      <button className="icon-btn danger" title="Удалить" aria-label={`Удалить пару ${m.from}`} onClick={() => onChange({ ...settings, mappings: settings.mappings.filter((_, j) => j !== i) })}>
                        <Icon name="trash" size={16} />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <span className="muted small">Запомненных пар нет.</span>
          )}
        </div>
      </div>
    </div>
  )
}

const SECTIONS: SectionKey[] = ['paid', 'shipDate', 'missing', 'dupes', 'plan', 'pay1C']

function Letters({ settings, onChange }: Props) {
  const l = settings.letters
  const set = (patch: Partial<Settings['letters']>) => onChange({ ...settings, letters: { ...l, ...patch } })
  return (
    <div className="form-grid">
      <p className="muted">
        Подстановки: <code>{'{менеджер}'}</code>, <code>{'{дата_отчёта}'}</code>, <code>{'{разделы}'}</code> — в письме, <code>{'{таблица}'}</code> — в разделе.
      </p>
      <div className="field stacked">
        <span>Тема письма</span>
        <input value={l.subject} onChange={(e) => set({ subject: e.target.value })} />
      </div>
      <div className="field stacked">
        <span>Текст письма</span>
        <textarea rows={7} value={l.body} onChange={(e) => set({ body: e.target.value })} />
      </div>
      {SECTIONS.map((k) => (
        <div className="field stacked" key={k}>
          <span>Раздел «{SECTION_TITLES[k]}»</span>
          <textarea rows={3} value={l.sections[k]} onChange={(e) => set({ sections: { ...l.sections, [k]: e.target.value } })} />
        </div>
      ))}
      <button
        onClick={() => {
          if (confirm('Вернуть все шаблоны писем к исходному тексту?')) set(DEFAULT_LETTERS)
        }}
      >
        <Icon name="refresh" size={16} />
        Вернуть исходные шаблоны
      </button>
    </div>
  )
}
