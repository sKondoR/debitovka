import { parseRates } from '../domain/rates'
import type { Rates } from '../domain/types'

export type Fetch = (url: string, init: { signal: AbortSignal }) => Promise<Response>

/**
 * Курсы с сервиса по готовому адресу. ЦБ РФ отвечает в windows-1251; читаем ответ как latin1:
 * нужны только коды валют и числа, они в ASCII и в любой из этих кодировок одинаковы.
 */
export async function fetchRates(url: string, fetchFn: Fetch): Promise<Rates> {
  let res: Response
  try {
    res = await fetchFn(url, { signal: AbortSignal.timeout(15_000) })
  } catch (err) {
    throw new Error(`Сервис курсов недоступен (${url}): ${(err as Error).message}`)
  }
  if (!res.ok) throw new Error(`Сервис курсов ответил ошибкой ${res.status} (${url}).`)
  return parseRates(Buffer.from(await res.arrayBuffer()).toString('latin1'))
}
