import { describe, expect, it } from 'vitest'
import { CBR_URL, cbrPageUrl, changedRates, needsRates, parseRates, ratesUrl, withLoadedRates } from './rates'
import { defaultSettings } from './settings'
import type { Rates, Settings } from './types'

/** Ответ ЦБ РФ в сокращении: так отвечает XML_daily.asp. */
const CBR_XML = `<?xml version="1.0" encoding="windows-1251"?><ValCurs Date="05.12.2026" name="Foreign Currency Market">
<Valute ID="R01035"><NumCode>826</NumCode><CharCode>GBP</CharCode><Nominal>1</Nominal><Name>Фунт</Name><Value>108,2082</Value></Valute>
<Valute ID="R01235"><NumCode>840</NumCode><CharCode>USD</CharCode><Nominal>1</Nominal><Name>Доллар США</Name><Value>78,2257</Value><VunitRate>78,2257</VunitRate></Valute>
<Valute ID="R01239"><NumCode>978</NumCode><CharCode>EUR</CharCode><Nominal>1</Nominal><Name>Евро</Name><Value>91,0544</Value></Valute>
<Valute ID="R01375"><NumCode>156</NumCode><CharCode>CNY</CharCode><Nominal>10</Nominal><Name>Юаней</Name><Value>108,7650</Value></Valute>
</ValCurs>`

const loaded: Rates = { USD: 78.2257, EUR: 91.0544, CNY: 10.8765 }
const onDate = (reportDate: string, patch: Partial<Settings> = {}): Settings => ({ ...defaultSettings(), reportDate, ...patch })

describe('курсы с сервиса', () => {
  it('адрес: {дата} — дата отчёта через косую черту', () => {
    expect(ratesUrl(CBR_URL, '2026-12-07')).toBe('https://www.cbr.ru/scripts/XML_daily.asp?date_req=07/12/2026')
    expect(ratesUrl(' https://mirror/daily.xml ', '2026-12-07')).toBe('https://mirror/daily.xml')
  })

  it('страница ЦБ РФ с курсами на дату отчёта', () => {
    expect(cbrPageUrl('2026-12-07')).toBe('https://www.cbr.ru/currency_base/daily/?UniDbQuery.Posted=True&UniDbQuery.To=07.12.2026')
  })

  it('курс за единицу: Value / Nominal, чужие валюты пропускаются', () => {
    expect(parseRates(CBR_XML)).toEqual(loaded)
  })

  it('валюты нет в ответе — курс пустой', () => {
    expect(parseRates(CBR_XML.replace(/<Valute ID="R01239">.*?<\/Valute>/, ''))).toEqual({ ...loaded, EUR: null })
  })

  it('ответ без курсов — ошибка', () => {
    expect(() => parseRates('<html>Сервис недоступен</html>')).toThrow('нет курсов USD, EUR и CNY')
  })

  it('курсы грузятся, если на дату отчёта их ещё нет', () => {
    expect(needsRates(onDate('2026-12-07'))).toBe(true)
    const s = withLoadedRates(onDate('2026-12-07'), '2026-12-07', loaded, '2026-12-07T07:00:00Z')
    expect(needsRates(s)).toBe(false)
    expect(needsRates({ ...s, reportDate: '2026-12-08' })).toBe(true)
  })

  it('загрузка ставит курсы в поля и сбрасывает ручные правки', () => {
    const manual = onDate('2026-12-07', { rates: { USD: 80, EUR: null, CNY: null } })
    const s = withLoadedRates(manual, '2026-12-07', loaded, '2026-12-07T07:00:00Z')
    expect(s.rates).toEqual(loaded)
    expect(s.ratesApi.loaded).toEqual({ date: '2026-12-07', at: '2026-12-07T07:00:00Z', rates: loaded })
    expect(changedRates(s)).toEqual([])
  })

  it('ответ на прежнюю дату отчёта не применяется', () => {
    const s = onDate('2026-12-08')
    expect(withLoadedRates(s, '2026-12-07', loaded, '2026-12-07T07:00:00Z')).toBe(s)
  })

  it('курс, изменённый вручную, отличается от загруженного', () => {
    const s = withLoadedRates(onDate('2026-12-07'), '2026-12-07', loaded, '2026-12-07T07:00:00Z')
    expect(changedRates({ ...s, rates: { ...loaded, EUR: 92 } })).toEqual(['EUR'])
    expect(changedRates({ ...s, rates: { ...loaded, CNY: null } })).toEqual(['CNY'])
    // Загрузка была на другую дату: сравнивать не с чем.
    expect(changedRates({ ...s, reportDate: '2026-12-08', rates: { ...loaded, EUR: 92 } })).toEqual([])
  })
})
