import { parseRates, ratesUrl } from '../domain/rates'
import type { IsoDate, Rates } from '../domain/types'
import { FOREIGN } from '../domain/types'
import { formatDate, formatNumber } from '../domain/values'
import type { Log } from './io'

/** Запрос в сеть: net.fetch в приложении (системный прокси, как у браузера), подделка в тестах. */
export type Fetch = (url: string, init: { signal: AbortSignal }) => Promise<Response>

/**
 * Курсы по готовому адресу. ЦБ РФ отвечает в windows-1251; ответ читается как latin1: нужны только коды валют и числа,
 * они в ASCII и в любой из этих кодировок одинаковы.
 */
async function download(address: string, fetchFn: Fetch): Promise<Rates> {
  const res = await fetchFn(address, { signal: AbortSignal.timeout(15_000) }).catch((err: Error) => {
    throw new Error(`Сервис курсов недоступен (${address}): ${err.message}`)
  })
  if (!res.ok) throw new Error(`Сервис курсов ответил ошибкой ${res.status} (${address}).`)
  return parseRates(Buffer.from(await res.arrayBuffer()).toString('latin1'))
}

/** Курсы с сервиса на дату отчёта. url — адрес из конфига с подстановкой {дата}. Итог — в лог. */
export async function loadRates(url: string, date: IsoDate, fetchFn: Fetch, log: Log): Promise<Rates> {
  const rates = await download(ratesUrl(url, date), fetchFn).catch((err: Error) => {
    throw new Error(`Курсы на ${formatDate(date)} не загружены. ${err.message}`)
  })
  log('info', `Курсы на ${formatDate(date)} загружены: ${FOREIGN.map((c) => `${c} ${rates[c] === null ? 'нет' : formatNumber(rates[c])}`).join(', ')}.`)
  return rates
}
