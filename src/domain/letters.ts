import type { SectionTable } from './check'
import type { LetterTemplates, SectionKey } from './types'

export const SECTION_TITLES: Record<SectionKey, string> = {
  paid: 'Оплаченные заказы',
  shipDate: 'Дата реализации',
  missing: 'Не включены',
  dupes: 'Повторяющиеся заказы',
  plan: 'Нужна новая дата оплаты',
  pay1C: 'Нет даты платежа (1С)',
}

/** Порядок разделов в письме. */
const ORDER: SectionKey[] = ['paid', 'shipDate', 'missing', 'dupes', 'plan', 'pay1C']

export const DEFAULT_LETTERS: LetterTemplates = {
  subject: 'Дебиторка на {дата_отчёта}: вопросы по вашему файлу',
  body: 'Здравствуйте, {менеджер}!\n\nПри сверке вашего файла дебиторки на {дата_отчёта} с 1С нашлись вопросы.\n\n{разделы}\n\nСпасибо!',
  sections: {
    paid: 'В файл по ошибке попали полностью оплаченные заказы. Они убраны из отчёта:\n{таблица}',
    shipDate: 'У отгруженных заказов не было даты последней реализации. Дата поставлена из 1С:\n{таблица}',
    missing: 'В 1С эти заказы отгружены, но не оплачены, а в вашем файле их нет. Пожалуйста, добавьте их или поясните:\n{таблица}',
    dupes: 'Эти номера заказов повторяются в файле. Пожалуйста, проверьте:\n{таблица}',
    plan: 'По этим заказам дата оплаты (план) не указана или уже прошла. Пришлите, пожалуйста, новые даты оплаты:\n{таблица}',
    pay1C: 'По этим отгруженным заказам не указана дата платежа (1С). Пришлите, пожалуйста, даты платежа:\n{таблица}',
  },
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

function tableHtml(t: SectionTable): string {
  const head = t.columns.map((c) => `<th style="${CELL};background:#e6f3af;text-align:left">${esc(c)}</th>`).join('')
  const body = t.rows.map((r) => `<tr>${r.map((c) => `<td style="${CELL}">${esc(c)}</td>`).join('')}</tr>`).join('')
  return `<table style="border-collapse:collapse;margin:6px 0 12px">${`<tr>${head}</tr>`}${body}</table>`
}

const tableText = (t: SectionTable) => [t.columns.join(' | '), ...t.rows.map((r) => r.join(' | '))].join('\n')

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

/** Письмо менеджеру: шаблон письма + разделы с таблицами. Пустые разделы не выводятся. */
export function renderLetter(
  tpl: LetterTemplates,
  data: { id: string; stage: 'A' | 'B'; managerName: string; firstName: string; email: string; reportDate: string; sections: Partial<Record<SectionKey, SectionTable>> },
): Letter {
  const keys = ORDER.filter((k) => data.sections[k]?.rows.length)
  const vars = { менеджер: data.firstName || data.managerName, дата_отчёта: data.reportDate }

  const sectionHtml = keys
    .map((k) => {
      const table = tableHtml(data.sections[k]!)
      const title = `<p style="font-family:Calibri,Arial,sans-serif;font-size:11pt;font-weight:bold;margin:12px 0 4px">${esc(SECTION_TITLES[k])}</p>`
      return title + paragraphs(fill(tpl.sections[k], vars), { таблица: table })
    })
    .join('')
  const sectionText = keys.map((k) => `${SECTION_TITLES[k]}\n${fill(tpl.sections[k], { ...vars, таблица: tableText(data.sections[k]!) })}`).join('\n\n')

  return {
    id: data.id,
    stage: data.stage,
    managerName: data.managerName,
    email: data.email,
    subject: fill(tpl.subject, vars),
    html: paragraphs(fill(tpl.body, vars), { разделы: sectionHtml }),
    text: fill(tpl.body, { ...vars, разделы: sectionText }),
  }
}
