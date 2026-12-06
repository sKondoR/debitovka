import type { IsoDate, LetterTemplates, Manager, SectionKey } from './types'
import { managerFullName } from './types'
import { formatDate } from './values'

interface Section {
  title: string
  /** Колонки таблицы раздела. */
  columns: string[]
  /** Текст раздела по умолчанию. */
  template: string
}

/** Разделы письма. Порядок записей — порядок разделов в письме и на вкладке «Конфиг». */
export const SECTIONS: Record<SectionKey, Section> = {
  paid: {
    title: 'Оплаченные заказы',
    columns: ['№ заказа', 'Заказчик', 'Валюта', 'Сумма счета', '% оплаты в 1С'],
    template: 'В файл по ошибке попали полностью оплаченные заказы. Они убраны из отчёта:\n{таблица}',
  },
  shipDate: {
    title: 'Дата реализации',
    columns: ['№ заказа', 'Заказчик', 'Дата реализации из 1С'],
    template: 'У отгруженных заказов не было даты последней реализации. Дата поставлена из 1С:\n{таблица}',
  },
  missing: {
    title: 'Не включены',
    columns: ['№ заказа', 'Клиент', 'Валюта', 'Сумма', 'Долг клиента', '% оплаты', '% отгрузки'],
    template: 'В 1С эти заказы отгружены, но не оплачены, а в вашем файле их нет. Пожалуйста, добавьте их или поясните:\n{таблица}',
  },
  dupes: {
    title: 'Повторяющиеся заказы',
    columns: ['№ заказа', 'Заказчик', 'Сколько раз'],
    template: 'Эти номера заказов повторяются в файле. Пожалуйста, проверьте:\n{таблица}',
  },
  plan: {
    title: 'Нужна новая дата оплаты',
    columns: ['№ заказа', 'Заказчик', 'Валюта', 'ДЗ по счету', 'Дата последней реализации', 'Дата оплаты (план)'],
    template: 'По этим заказам дата оплаты (план) не указана или уже прошла. Пришлите, пожалуйста, новые даты оплаты:\n{таблица}',
  },
  pay1C: {
    title: 'Нет даты платежа (1С)',
    columns: ['№ заказа', 'Заказчик', 'Валюта', 'ДЗ по счету', 'Дата последней реализации'],
    template: 'По этим отгруженным заказам не указана дата платежа (1С). Пришлите, пожалуйста, даты платежа:\n{таблица}',
  },
}

export const SECTION_KEYS = Object.keys(SECTIONS) as SectionKey[]

/** Строки таблиц разделов письма: по строке текста на заказ, в порядке колонок раздела. */
export type SectionRows = Partial<Record<SectionKey, string[][]>>

/** В разделах есть хоть одна строка: только тогда менеджеру готовится письмо. */
export const hasSections = (sections: SectionRows) => SECTION_KEYS.some((k) => sections[k]?.length)

export const DEFAULT_LETTERS: LetterTemplates = {
  subject: 'Дебиторка на {дата_отчёта}: вопросы по вашему файлу',
  body: 'Здравствуйте, {менеджер}!\n\nПри сверке вашего файла дебиторки на {дата_отчёта} с 1С нашлись вопросы.\n\n{разделы}\n\nСпасибо!',
  sections: Object.fromEntries(SECTION_KEYS.map((k) => [k, SECTIONS[k].template])) as Record<SectionKey, string>,
}

export interface Letter {
  id: string
  stage: 'A' | 'B'
  managerName: string
  email: string
  subject: string
  html: string
  text: string
}

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

const fill = (tpl: string, vars: Record<string, string>) => tpl.replace(/\{([^{}]+)\}/g, (all, k: string) => vars[k] ?? all)

const CELL = 'border:1px solid #999;padding:4px 8px;font-family:Calibri,Arial,sans-serif;font-size:11pt'

function tableHtml(columns: string[], rows: string[][]): string {
  const head = columns.map((c) => `<th style="${CELL};background:#e6f3af;text-align:left">${esc(c)}</th>`).join('')
  const body = rows.map((r) => `<tr>${r.map((c) => `<td style="${CELL}">${esc(c)}</td>`).join('')}</tr>`).join('')
  return `<table style="border-collapse:collapse;margin:6px 0 12px">${`<tr>${head}</tr>`}${body}</table>`
}

const tableText = (columns: string[], rows: string[][]) => [columns.join(' | '), ...rows.map((r) => r.join(' | '))].join('\n')

/** Текст шаблона в HTML: абзацы по пустой строке, переносы строк — <br>. Подстановки из html вставляются готовым HTML. */
const paragraphs = (s: string, html: Record<string, string>) =>
  s
    .split(/\n{2,}/)
    .map((p) =>
      p
        .split(/(\{[^{}]+\})/)
        .map((seg) => {
          const block = /^\{[^{}]+\}$/.test(seg) ? html[seg.slice(1, -1)] : undefined
          if (block !== undefined) return block
          const t = seg.trim()
          return t ? `<p style="font-family:Calibri,Arial,sans-serif;font-size:11pt;margin:0 0 10px">${esc(t).replace(/\n/g, '<br>')}</p>` : ''
        })
        .join(''),
    )
    .join('')

/** Письмо менеджеру этапа A или B: шаблон письма + разделы с таблицами. Пустые разделы не выводятся. */
export function renderLetter(tpl: LetterTemplates, data: { stage: 'A' | 'B'; manager: Manager; reportDate: IsoDate; sections: SectionRows }): Letter {
  const { manager, sections } = data
  const managerName = managerFullName(manager)
  const keys = SECTION_KEYS.filter((k) => sections[k]?.length)
  const vars = { менеджер: manager.firstName || managerName, дата_отчёта: formatDate(data.reportDate) }

  const sectionHtml = keys
    .map((k) => {
      const table = tableHtml(SECTIONS[k].columns, sections[k]!)
      const title = `<p style="font-family:Calibri,Arial,sans-serif;font-size:11pt;font-weight:bold;margin:12px 0 4px">${esc(SECTIONS[k].title)}</p>`
      return title + paragraphs(fill(tpl.sections[k], vars), { таблица: table })
    })
    .join('')
  const sectionText = keys.map((k) => `${SECTIONS[k].title}\n${fill(tpl.sections[k], { ...vars, таблица: tableText(SECTIONS[k].columns, sections[k]!) })}`).join('\n\n')

  return {
    id: `${data.stage}-${manager.id}`,
    stage: data.stage,
    managerName,
    email: manager.email,
    subject: fill(tpl.subject, vars),
    html: paragraphs(fill(tpl.body, vars), { разделы: sectionHtml }),
    text: fill(tpl.body, { ...vars, разделы: sectionText }),
  }
}
