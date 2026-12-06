import { ratesUrl } from '../domain/rates'
import type { IsoDate, Rates } from '../domain/types'
import { FOREIGN } from '../domain/types'
import { formatDate, formatNumber } from '../domain/values'
import { fetchRates, type Fetch } from '../infra/rates'
import type { Log } from './io'

/** Курсы с сервиса на дату отчёта. url — адрес из конфига с подстановкой {дата}. Итог — в лог. */
export async function loadRates(url: string, date: IsoDate, fetchFn: Fetch, log: Log): Promise<Rates> {
  const rates = await fetchRates(ratesUrl(url, date), fetchFn).catch((err: Error) => {
    throw new Error(`Курсы на ${formatDate(date)} не загружены. ${err.message}`)
  })
  log('info', `Курсы на ${formatDate(date)} загружены: ${FOREIGN.map((c) => `${c} ${rates[c] === null ? 'нет' : formatNumber(rates[c])}`).join(', ')}.`)
  return rates
}
