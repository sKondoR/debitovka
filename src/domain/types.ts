/** Значение ячейки после чтения: формулы уже заменены результатом, даты — объекты Date. */
export type CellValue = string | number | boolean | Date | null

/** Непустая строка листа без Excel: номер строки, ячейки и цвет шрифта. */
export interface GridRow {
  /** Номер строки на листе Excel (с 1). */
  row: number
  cells: CellValue[]
  /** Цвет шрифта строки ARGB (FFA0A0A4) или null, если цвет не задан явно. */
  fontArgb: string | null
}

/** Ячейка книги для сверки: значение или формула. result — значение, которое сохранил Excel; нет его — формулу считает domain. */
export type BookCell = CellValue | { formula: string; result?: CellValue }

/** Лист книги для сверки без Excel. */
export interface BookSheet {
  name: string
  /** Ячейки по строкам: cells[строка − 1][колонка − 1]. Пустые строки и ячейки могут отсутствовать. */
  cells: BookCell[][]
}

export type Currency = 'RUB' | 'USD' | 'EUR' | 'CNY'
export const CURRENCIES: Currency[] = ['RUB', 'USD', 'EUR', 'CNY']
export const FOREIGN: Exclude<Currency, 'RUB'>[] = ['USD', 'EUR', 'CNY']
/** Как валюта пишется в ячейке «Валюта» отчётов. */
export const CURRENCY_LABEL: Record<Currency, string> = { RUB: 'руб.', USD: 'USD', EUR: 'EUR', CNY: 'CNY' }

/** Дата без времени: «2026-12-05». Строка, чтобы часовой пояс не сдвигал день. */
export type IsoDate = string

export interface Manager {
  id: string
  lastName: string
  firstName: string
  email: string
  /** «Дата оплаты (1С)» этого менеджера клиент проверяет вручную. */
  manualPay1C: boolean
}

export const managerFullName = (m: Manager) => `${m.lastName} ${m.firstName}`.trim()

export type Rates = Record<Exclude<Currency, 'RUB'>, number | null>

/** Одобренная пара «как было → как надо», запоминается, если включена память. */
export interface Mapping {
  kind: 'column' | 'firm'
  from: string
  to: string
}

export type LogLevel = 'info' | 'warn' | 'error' | 'done'

/** Сообщение для лога: domain решает, что сообщить, application пишет это в лог. */
export interface Diagnostic {
  /** «done» — отметка конца этапа, её пишет application. */
  level: Exclude<LogLevel, 'done'>
  text: string
}

export type SectionKey = 'paid' | 'shipDate' | 'missing' | 'dupes' | 'plan' | 'pay1C'

export interface LetterTemplates {
  subject: string
  body: string
  sections: Record<SectionKey, string>
}

export interface Settings {
  managers: Manager[]
  paths: {
    templateGeneral: string
    templateDebt: string
    managersDir: string
    oneCDir: string
    resultsDir: string
  }
  reportDate: IsoDate
  /** День последнего запуска. В новый день дата отчёта становится сегодняшней. Пусто — приложение ещё не запускалось. */
  openedOn: IsoDate | ''
  rates: Rates
  ratesApi: {
    /** Адрес сервиса курсов, {дата} — дата отчёта. */
    url: string
    /** Что вернул сервис и на какую дату отчёта. Курс в поле, который отличается от загруженного, изменён вручную. */
    loaded: { date: IsoDate; at: string; rates: Rates } | null
  }
  rules: {
    kopeckThreshold: number
    greyFont: string
    currencyFill: Record<Currency, string>
    rememberMappings: boolean
  }
  mappings: Mapping[]
  letters: LetterTemplates
  /** Отчёты, которые записало приложение (полные пути). Сборка и проверка удаляют только их: чужой файл с похожим именем не трогают. */
  appReports: string[]
}
