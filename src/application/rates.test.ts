import { describe, expect, it } from 'vitest'
import { loadRates } from './rates'

const XML = '<ValCurs><Valute><CharCode>USD</CharCode><Nominal>1</Nominal><Value>78,2257</Value></Valute></ValCurs>'

describe('загрузка курсов', () => {
  it('адрес на дату отчёта, курсы в лог', async () => {
    const urls: string[] = []
    const lines: string[] = []
    const rates = await loadRates('https://cbr/?d={дата}', '2026-12-07', async (u) => (urls.push(u), new Response(XML)), (_l, t) => lines.push(t))
    expect(urls).toEqual(['https://cbr/?d=07/12/2026'])
    expect(rates).toEqual({ USD: 78.2257, EUR: null, CNY: null })
    expect(lines).toEqual(['Курсы на 07.12.2026 загружены: USD 78,2257, EUR нет, CNY нет.'])
  })

  it('ошибка сервиса — с датой отчёта', async () => {
    const fail = async () => new Response('', { status: 503 })
    await expect(loadRates('https://cbr/', '2026-12-07', fail, () => {})).rejects.toThrow('Курсы на 07.12.2026 не загружены. Сервис курсов ответил ошибкой 503')
  })
})
