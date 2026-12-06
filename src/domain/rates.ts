import type { IsoDate, Rates, Settings } from './types'
import { FOREIGN } from './types'
import { formatDate, num } from './values'

/** Сервис курсов по умолчанию: ежедневные курсы ЦБ РФ. {дата} — дата отчёта «ДД/ММ/ГГГГ». */
export const CBR_URL = 'https://www.cbr.ru/scripts/XML_daily.asp?date_req={дата}'

/** Страница сайта ЦБ РФ с курсами на дату: там курсы можно проверить глазами. */
export const cbrPageUrl = (date: IsoDate) => `https://www.cbr.ru/currency_base/daily/?UniDbQuery.Posted=True&UniDbQuery.To=${formatDate(date)}`

/** Адрес запроса курсов на дату: «{дата}» → «07/12/2026». Без «{дата}» адрес идёт как есть. */
export const ratesUrl = (template: string, date: IsoDate) => template.trim().replaceAll('{дата}', formatDate(date).replaceAll('.', '/'))

/**
 * Курсы из ответа в формате ЦБ РФ (XML_daily): курс за одну единицу = Value / Nominal.
 * Валюты нет в ответе — её курс null. Нет ни одной из USD, EUR, CNY — ответ не про курсы, ошибка.
 */
export function parseRates(xml: string): Rates {
  const rates: Rates = { USD: null, EUR: null, CNY: null }
  for (const [, body] of xml.matchAll(/<Valute\b[^>]*>([\s\S]*?)<\/Valute>/g)) {
    const tag = (name: string) => new RegExp(`<${name}>([^<]*)</${name}>`).exec(body!)?.[1] ?? ''
    const code = FOREIGN.find((c) => c === tag('CharCode').trim())
    const value = num(tag('Value'))
    const nominal = num(tag('Nominal')) ?? 1
    if (code && value !== null && nominal > 0) rates[code] = value / nominal
  }
  if (FOREIGN.every((c) => rates[c] === null)) throw new Error('В ответе сервиса нет курсов USD, EUR и CNY. Нужен ответ в формате ЦБ РФ (XML_daily).')
  return rates
}

/** Курсы, загруженные с сервиса на дату отчёта. Загрузка на другую дату — null. */
export const loadedRates = (s: Settings) => (s.ratesApi.loaded?.date === s.reportDate ? s.ratesApi.loaded : null)

/** Курсы с сервиса ещё не загружены на дату отчёта: окно грузит их само. */
export const needsRates = (s: Settings) => loadedRates(s) === null

/** Курсы с сервиса на дату отчёта — в поля курсов. Ответ на прежнюю дату отчёта не применяется. */
export function withLoadedRates(s: Settings, date: IsoDate, rates: Rates, at: string): Settings {
  if (s.reportDate !== date) return s
  return { ...s, rates, ratesApi: { ...s.ratesApi, loaded: { date, at, rates } } }
}

/** Валюты, чей курс клиент изменил вручную: курс в поле отличается от загруженного на дату отчёта. */
export function changedRates(s: Settings) {
  const loaded = loadedRates(s)
  return loaded ? FOREIGN.filter((c) => s.rates[c] !== loaded.rates[c]) : []
}
