import { describe, expect, it } from 'vitest'
import { byLastName, changedFields, defaultSettings, isHexColor, mappingMemory, mergeSettings, missingRates, newMappings, startDay, toRemember } from './settings'
import type { Mapping, Settings } from './types'

const pair: Mapping = { kind: 'firm', from: 'А', to: 'Б' }
const withMemory = (on: boolean, mappings: Mapping[]): Settings => {
  const s = defaultSettings()
  return { ...s, mappings, rules: { ...s.rules, rememberMappings: on } }
}

describe('настройки', () => {
  it('правка окна — только изменённые поля верхнего уровня', () => {
    const s = defaultSettings()
    const next = { ...s, rules: { ...s.rules, kopeckThreshold: 5 } }
    expect(changedFields(s, next)).toEqual({ rules: next.rules })
    expect(changedFields(s, s)).toEqual({})
  })

  it('новые поля получают значения по умолчанию, сохранённые остаются', () => {
    const s = mergeSettings({ reportDate: '2026-12-05', rules: { kopeckThreshold: 5 } as Settings['rules'] })
    expect(s.reportDate).toBe('2026-12-05')
    expect(s.rules.kopeckThreshold).toBe(5)
    expect(s.rules.greyFont).toBe('A0A0A4')
    expect(s.letters.sections.pay1C).toBe(defaultSettings().letters.sections.pay1C)
  })

  it('новый день: дата отчёта становится сегодняшней', () => {
    const s = { ...defaultSettings(), reportDate: '2026-12-01', openedOn: '2026-12-06' }
    expect(startDay(s, '2026-12-07')).toMatchObject({ reportDate: '2026-12-07', openedOn: '2026-12-07' })
    // Тот же день: дату отчёта, выбранную вручную, не трогаем.
    const same = { ...s, openedOn: '2026-12-07' }
    expect(startDay(same, '2026-12-07')).toBe(same)
  })

  it('менеджеры по алфавиту фамилий', () => {
    expect(byLastName([{ lastName: 'Петров' }, { lastName: 'Ёлкин' }, { lastName: 'Иванов' }]).map((m) => m.lastName)).toEqual(['Ёлкин', 'Иванов', 'Петров'])
  })

  it('пустые курсы', () => {
    expect(missingRates({ USD: 80, EUR: null, CNY: null })).toEqual(['EUR', 'CNY'])
    expect(missingRates({ USD: 80, EUR: 90, CNY: 11 })).toEqual([])
  })

  it('код цвета из 6 знаков', () => {
    expect(isHexColor('A0A0A4')).toBe(true)
    expect(isHexColor('#a0a0a4')).toBe(true)
    expect(isHexColor('A0A0A')).toBe(false)
    expect(isHexColor('серый')).toBe(false)
  })
})

describe('память сопоставлений', () => {
  it('новые пары без повторов: ни с памятью, ни между собой', () => {
    const add = [pair, { kind: 'column' as const, from: 'А', to: 'Б' }, { kind: 'column' as const, from: 'А', to: 'Б' }]
    expect(newMappings([pair], add)).toEqual([{ kind: 'column', from: 'А', to: 'Б' }])
  })

  it('выключенная память не применяется и не пополняется', () => {
    expect(mappingMemory(withMemory(false, [pair]))).toEqual([])
    expect(toRemember(withMemory(false, []), [pair])).toEqual([])
  })

  it('включённая память применяется и пополняется только новыми парами', () => {
    expect(mappingMemory(withMemory(true, [pair]))).toEqual([pair])
    expect(toRemember(withMemory(true, [pair]), [pair])).toEqual([])
    expect(toRemember(withMemory(true, []), [pair])).toEqual([pair])
  })
})
