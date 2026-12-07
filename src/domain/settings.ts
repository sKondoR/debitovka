import { DEFAULT_LETTERS } from './letters'
import { CBR_URL } from './rates'
import type { IsoDate, Mapping, Rates, Settings } from './types'
import { FOREIGN } from './types'

export const todayIso = (): IsoDate => {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

/** Настройки при первом запуске. Цвета валют — светлые заливки, как в шаблоне ОБЩАЯ. */
export function defaultSettings(): Settings {
  return {
    managers: [],
    paths: { templateGeneral: '', templateDebt: '', managersDir: '', oneCDir: '', resultsDir: '' },
    reportDate: todayIso(),
    openedOn: '',
    rates: { USD: null, EUR: null, CNY: null },
    ratesApi: { url: CBR_URL, loaded: null },
    rules: {
      kopeckThreshold: 1,
      greyFont: 'A0A0A4',
      currencyFill: { RUB: '', USD: 'FBE5D6', EUR: 'DDEBF7', CNY: 'E2EFDA' },
      rememberMappings: false,
    },
    mappings: [],
    letters: DEFAULT_LETTERS,
    appReports: [],
  }
}

/** Сохранённые настройки поверх значений по умолчанию: новые поля получают значения по умолчанию. */
export function mergeSettings(saved: Partial<Settings>): Settings {
  const d = defaultSettings()
  return {
    ...d,
    ...saved,
    paths: { ...d.paths, ...saved.paths },
    rates: { ...d.rates, ...saved.rates },
    ratesApi: { ...d.ratesApi, ...saved.ratesApi },
    rules: { ...d.rules, ...saved.rules, currencyFill: { ...d.rules.currencyFill, ...saved.rules?.currencyFill } },
    letters: { ...d.letters, ...saved.letters, sections: { ...d.letters.sections, ...saved.letters?.sections } },
  }
}

/** Запуск приложения: в новый день дата отчёта становится сегодняшней. В тот же день настройки не меняются. */
export const startDay = (s: Settings, today: IsoDate): Settings => (s.openedOn === today ? s : { ...s, reportDate: today, openedOn: today })

/** Поля верхнего уровня, которые изменились: правка окна для процесса. Правки настроек не меняют объекты неизменённых полей. */
export const changedFields = (prev: Settings, next: Settings): Partial<Settings> =>
  Object.fromEntries(Object.entries(next).filter(([k, v]) => prev[k as keyof Settings] !== v)) as Partial<Settings>

/** Фамилии менеджеров по алфавиту: в этом порядке идут блоки отчётов. */
export const byLastName = <T extends { lastName: string }>(list: T[]) => [...list].sort((a, b) => a.lastName.localeCompare(b.lastName, 'ru'))

/** Пары для памяти сопоставлений, которых в ней ещё нет. Без повторов. */
export function newMappings(known: Mapping[], add: Mapping[]): Mapping[] {
  const key = (m: Mapping) => JSON.stringify([m.kind, m.from, m.to])
  const seen = new Set(known.map(key))
  const out: Mapping[] = []
  for (const m of add) {
    if (seen.has(key(m))) continue
    seen.add(key(m))
    out.push(m)
  }
  return out
}

/** Память сопоставлений для проверки: пуста, если память выключена. */
export const mappingMemory = (s: Settings): Mapping[] => (s.rules.rememberMappings ? s.mappings : [])

/** Одобренные пары, которые надо дописать в память: только новые и только при включённой памяти. */
export const toRemember = (s: Settings, approved: Mapping[]): Mapping[] => (s.rules.rememberMappings ? newMappings(s.mappings, approved) : [])

/** Валюты без курса на дату отчёта: формулы с ними дадут 0. */
export const missingRates = (rates: Rates) => FOREIGN.filter((c) => rates[c] === null)

/** Код цвета из 6 знаков, «#» в начале можно: «A0A0A4». */
export const isHexColor = (s: string) => /^#?[0-9a-f]{6}$/i.test(s)
