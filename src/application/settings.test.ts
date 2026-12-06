import { describe, expect, it } from 'vitest'
import { defaultSettings } from '../domain/settings'
import type { Settings } from '../domain/types'
import type { Fetch } from './rates'
import type { SettingsEvent } from './settings'
import { createSettings } from './settings'

const xml = (usd: string) => `<ValCurs><Valute><CharCode>USD</CharCode><Nominal>1</Nominal><Value>${usd}</Value></Valute></ValCurs>`

async function setup(over: Partial<Settings> = {}, fetch: Fetch = async () => new Response(xml('78,2257')), slowSave = 0) {
  let disk: Settings = { ...defaultSettings(), reportDate: '2026-12-07', openedOn: '2026-12-07', ...over }
  const saves: Settings[] = []
  const events: SettingsEvent[] = []
  const logged: string[] = []
  let failSave: string | null = null
  let writing = 0
  let overlaps = 0
  const store = {
    load: async () => disk,
    save: async (s: Settings) => {
      if (failSave) throw new Error(failSave)
      if (writing++) overlaps++
      await new Promise((r) => setTimeout(r, slowSave))
      writing--
      saves.push(s)
      disk = s
    },
  }
  const owner = await createSettings({ store, today: '2026-12-07', fetch, log: (_l, t) => void logged.push(t), emit: (e) => void events.push(e), delay: 10_000 })
  return { owner, saves, events, logged, overlaps: () => overlaps, disk: () => disk, failSave: (text: string | null) => (failSave = text) }
}

describe('настройки в процессе Electron', () => {
  it('новый день: дата отчёта — сегодня, сразу на диск', async () => {
    const { owner, saves } = await setup({ reportDate: '2026-12-01', openedOn: '2026-12-01' })
    expect(owner.get().reportDate).toBe('2026-12-07')
    expect(saves).toHaveLength(1)
  })

  it('правка окна видна сразу, на диск — одной записью после паузы', async () => {
    const { owner, saves, disk } = await setup()
    owner.change({ rules: { ...owner.get().rules, kopeckThreshold: 5 } })
    owner.change({ letters: { ...owner.get().letters, subject: 'Тема' } })
    expect(owner.get().rules.kopeckThreshold).toBe(5)
    expect(saves).toHaveLength(0)
    await owner.flush()
    expect(saves).toHaveLength(1)
    expect([disk().rules.kopeckThreshold, disk().letters.subject]).toEqual([5, 'Тема'])
  })

  it('записи на диск идут по одной: последняя — с последней правкой', async () => {
    const { owner, saves, overlaps, disk } = await setup({}, undefined, 20)
    owner.change({ openedOn: 'a' })
    const first = owner.flush()
    owner.change({ openedOn: 'b' })
    await Promise.all([first, owner.flush()])
    expect(overlaps()).toBe(0)
    expect(saves.map((s) => s.openedOn)).toEqual(['b', 'b'])
    expect(disk().openedOn).toBe('b')
  })

  it('память сопоставлений: только новые пары при включённой памяти, окну — событием', async () => {
    const pair = { kind: 'firm' as const, from: 'НИИ ТП', to: 'АО "НИИ"' }
    const off = await setup()
    expect(off.owner.remember([pair])).toEqual([])
    expect(off.events).toEqual([])

    const { owner, events } = await setup({ rules: { ...defaultSettings().rules, rememberMappings: true } })
    // Окно правит другое поле, пока идёт этап: пары не затирают правку, правка не затирает пары.
    owner.change({ managers: [{ id: 'm1', lastName: 'Иванов', firstName: 'Иван', email: '', manualPay1C: false }] })
    expect(owner.remember([pair, pair])).toEqual([pair])
    expect(owner.remember([pair])).toEqual([])
    expect(owner.get().mappings).toEqual([pair])
    expect(owner.get().managers).toHaveLength(1)
    expect(events).toEqual([{ kind: 'patch', patch: { mappings: [pair] } }])
  })

  it('ошибка записи — окну событием, следующая запись повторяет попытку', async () => {
    const { owner, events, failSave } = await setup()
    failSave('диск полон')
    owner.change({ openedOn: '2026-12-07' })
    await owner.flush()
    expect(events.at(-1)).toEqual({ kind: 'saved', error: 'диск полон' })
    failSave(null)
    owner.change({ openedOn: '2026-12-07' })
    await owner.flush()
    expect(events.at(-1)).toEqual({ kind: 'saved', error: null })
  })

  it('курсы: при запуске — только если на дату отчёта их нет; кнопка — всегда', async () => {
    let calls = 0
    const { owner, events } = await setup({}, async () => (calls++, new Response(xml('78,2257'))))
    await owner.refreshRates(false)
    expect(owner.get().rates.USD).toBe(78.2257)
    expect(owner.get().ratesApi.loaded?.date).toBe('2026-12-07')
    expect(events.filter((e) => e.kind !== 'saved').map((e) => e.kind)).toEqual(['rates', 'patch', 'rates'])
    await owner.refreshRates(false)
    expect(calls).toBe(1)
    await owner.refreshRates(true)
    expect(calls).toBe(2)
  })

  it('курсы: смена даты отчёта грузит курсы на неё; ответ на прежнюю дату не применяется', async () => {
    const answers: ((r: Response) => void)[] = []
    const { owner, events } = await setup({}, () => new Promise<Response>((res) => answers.push(res)))
    const first = owner.refreshRates(true)
    owner.change({ reportDate: '2026-12-08' })
    expect(answers).toHaveLength(2)
    answers[0]!(new Response(xml('70')))
    await first
    expect(owner.get().rates.USD).toBeNull()
    // Ответ на устаревший запрос не снимает «идёт загрузка».
    expect(events.at(-1)).toEqual({ kind: 'rates', busy: true, error: null })
    answers[1]!(new Response(xml('80')))
    await expect.poll(() => owner.get().rates.USD).toBe(80)
    expect(owner.get().ratesApi.loaded?.date).toBe('2026-12-08')
  })

  it('курсы: ошибка сервиса — окну событием с текстом и в лог', async () => {
    const { owner, events, logged } = await setup({}, async () => new Response('', { status: 503 }))
    await owner.refreshRates(true)
    expect(events.at(-1)).toMatchObject({ kind: 'rates', busy: false })
    expect(logged.at(-1)).toMatch(/^Курсы на 07\.12\.2026 не загружены/)
    expect((events.at(-1) as { error: string }).error).toMatch(/^Курсы на 07\.12\.2026 не загружены\. Сервис курсов ответил ошибкой 503/)
  })
})
