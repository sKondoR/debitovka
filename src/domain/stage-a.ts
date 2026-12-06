import type { ManagerCheck } from './check'
import type { Folder } from './files'
import { matchFile, orphanFiles } from './files'
import { byLastName } from './settings'
import type { Diagnostic, Manager } from './types'
import { managerFullName } from './types'

/** Файл менеджера и его выгрузка 1С: имена файлов в своих папках. */
export interface ManagerFiles {
  manager: Manager
  managerFile: string
  oneCFile: string
}

/**
 * Этап A: пара файлов каждого менеджера, менеджеры по алфавиту фамилий (docs/SPEC.md, 5.1).
 * Нет файла в одной из папок или их несколько — менеджер пропущен. Файл без карточки — предупреждение.
 */
export function pairFiles(managers: Manager[], folders: { managers: Folder; oneC: Folder }): { pairs: ManagerFiles[]; diagnostics: Diagnostic[] } {
  const diagnostics: Diagnostic[] = []
  for (const n of orphanFiles(folders.managers.names, managers)) diagnostics.push({ level: 'warn', text: `Файл «${n}» в папке менеджеров: нет карточки менеджера с такой фамилией.` })
  for (const n of orphanFiles(folders.oneC.names, managers)) diagnostics.push({ level: 'warn', text: `Файл «${n}» в папке 1С: нет карточки менеджера с такой фамилией.` })

  const pairs: ManagerFiles[] = []
  for (const manager of byLastName(managers)) {
    const name = managerFullName(manager)
    const mf = matchFile(folders.managers, manager.lastName, `${name}, файл менеджера`)
    const cf = matchFile(folders.oneC, manager.lastName, `${name}, выгрузка 1С`)
    if (mf.ok && cf.ok) pairs.push({ manager, managerFile: mf.name, oneCFile: cf.name })
    else for (const r of [mf, cf]) if (!r.ok) diagnostics.push({ level: 'warn', text: `${r.error} Менеджер пропущен.` })
  }
  return { pairs, diagnostics }
}

/** Сообщения лога о проверке менеджера. Есть ошибки — менеджер пропущен, остальное не сообщается. */
export function checkLog(check: ManagerCheck, files: ManagerFiles): Diagnostic[] {
  const name = check.managerName
  if (check.errors.length) return check.errors.map((e) => ({ level: 'error', text: `${name}: ${e} Менеджер пропущен.` }))
  return [
    ...check.notices.map((n) => ({ level: n.level, text: `${name}: ${n.text}` })),
    { level: 'info', text: `${name}: ${files.managerFile} + ${files.oneCFile} — предложений ${check.proposals.length}, не включено заказов ${check.missing.length}.` },
  ]
}

/** Отчёт о серых строках 1С: они пропущены во всех задачах. Строка, которая есть в файле менеджера, — предупреждение. */
export function greyLog(checks: ManagerCheck[]): Diagnostic[] {
  const out: Diagnostic[] = []
  let total = 0
  for (const c of checks) {
    total += c.grey.length
    if (!c.grey.length) continue
    out.push({ level: 'info', text: `${c.managerName}: серых строк 1С пропущено ${c.grey.length}.` })
    for (const g of c.grey) out.push({ level: g.inManagerFile ? 'warn' : 'info', text: `  ${g.number || 'без номера'} — ${g.client || 'без клиента'}${g.inManagerFile ? ' — есть в файле менеджера' : ''}` })
  }
  out.push({ level: 'info', text: `Серых строк 1С пропущено всего: ${total}.` })
  return out
}
