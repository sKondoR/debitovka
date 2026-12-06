import { describe, expect, it } from 'vitest'
import { DEFAULT_LETTERS, hasSections, renderLetter } from './letters'
import { manager } from './test-fixtures'

describe('письма', () => {
  it('разделы с таблицами по реестру, пустые не выводятся', () => {
    const l = renderLetter(DEFAULT_LETTERS, { stage: 'B', manager, reportDate: '2026-12-05', sections: { plan: [['А-1', 'Альфа', 'руб.', '1 000,00', '—', 'нет']] } })
    expect(l.id).toBe('B-m1')
    expect(l.subject).toContain('05.12.2026')
    expect(l.html).toContain('<table')
    expect(l.html).toContain('Дата оплаты (план)</th>')
    expect(l.html).toContain('Иван')
    expect(l.html).not.toContain('Оплаченные заказы')
  })

  it('текст ячеек экранируется в HTML, текстовая версия — таблица через «|»', () => {
    const l = renderLetter(DEFAULT_LETTERS, { stage: 'A', manager, reportDate: '2026-12-05', sections: { dupes: [['А-1', 'ООО "<Альфа>"', '2']] } })
    expect(l.html).toContain('ООО &quot;&lt;Альфа&gt;&quot;')
    expect(l.text).toContain('А-1 | ООО "<Альфа>" | 2')
  })

  it('письмо нужно, только если в разделах есть строки', () => {
    expect(hasSections({})).toBe(false)
    expect(hasSections({ paid: [] })).toBe(false)
    expect(hasSections({ paid: [], dupes: [['А-1', 'Альфа', '2']] })).toBe(true)
  })

  it('неизвестная подстановка остаётся как есть', () => {
    const l = renderLetter({ ...DEFAULT_LETTERS, subject: '{нет_такой} {дата_отчёта}' }, { stage: 'A', manager, reportDate: '2026-12-05', sections: {} })
    expect(l.subject).toBe('{нет_такой} 05.12.2026')
  })
})
