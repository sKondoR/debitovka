import type { Notice, Proposal } from '../domain/check'
import type { Letter } from '../domain/letters'
import type { Mapping, Settings } from '../domain/types'
import type { Log, Prepared } from './stages'
import { applyCheck, buildReports, resetReports, runCheck } from './stages'

/** Итог проверки этапа A для экрана одобрения. */
export interface CheckView {
  managers: {
    managerId: string
    managerName: string
    proposals: Proposal[]
    notices: Notice[]
    missingCount: number
    greyCount: number
  }[]
}

/** Что показывает окно: экран одобрения (до одобрения), письма обоих этапов и файлы отчётов. */
export interface SessionState {
  check: CheckView | null
  letters: Letter[]
  files: string[]
}

/** Текущие настройки и их сохранение: сессия дописывает в них память сопоставлений. */
export interface SettingsAccess {
  get(): Settings
  save(s: Settings): Promise<void>
}

const view = (prepared: Prepared[]): CheckView => ({
  managers: prepared.map((p) => ({
    managerId: p.manager.id,
    managerName: p.check.managerName,
    proposals: p.check.proposals,
    notices: p.check.notices,
    missingCount: p.check.missing.length,
    greyCount: p.check.grey.length,
  })),
})

/** Пары, которых ещё нет в памяти: без повторов. */
function newMappings(known: Mapping[], add: Mapping[]): Mapping[] {
  const out: Mapping[] = []
  const same = (a: Mapping) => (b: Mapping) => a.kind === b.kind && a.from === b.from && a.to === b.to
  for (const m of add) if (!known.some(same(m)) && !out.some(same(m))) out.push(m)
  return out
}

/**
 * Сессия этапов, пока открыто окно: проверка до одобрения, письма и отчёты.
 * Новая проверка сбрасывает этап B: удаляет отчёты и письма о дате оплаты.
 * Этапы идут по одному: вызов во время другого этапа — ошибка.
 */
export function createSession(settings: SettingsAccess, log: Log) {
  let prepared: Prepared[] | null = null
  let letters: Letter[] = []
  let files: string[] = []
  let running = false

  const state = (): SessionState => ({ check: prepared && view(prepared), letters, files })
  const replaceLetters = (stage: Letter['stage'], next: Letter[]) => {
    letters = [...letters.filter((l) => l.stage !== stage), ...next]
  }
  const exclusive = async (fn: () => Promise<void>): Promise<SessionState> => {
    if (running) throw new Error('Подождите: предыдущий этап ещё выполняется.')
    running = true
    try {
      await fn()
      return state()
    } finally {
      running = false
    }
  }

  return {
    /** Этап A, шаг 1. Сброс этапа B — только после удачной проверки: при ошибке отчёты остаются. */
    check: () =>
      exclusive(async () => {
        const s = settings.get()
        const next = await runCheck(s, log)
        await resetReports(s, log)
        replaceLetters('B', [])
        files = []
        prepared = next
      }),

    /** Этап A, шаг 2: копии и письма по одобренным предложениям (ids), новые пары — в память. */
    approve: (ids: string[]) =>
      exclusive(async () => {
        if (!prepared?.length) throw new Error('Сначала нажмите «Проверить файлы менеджеров».')
        const res = await applyCheck(prepared, new Set(ids), settings.get(), log)
        prepared = null
        replaceLetters('A', res.letters)
        // Настройки — после записи копий: клиент мог сохранить правки, пока этап шёл.
        const s = settings.get()
        const added = s.rules.rememberMappings ? newMappings(s.mappings, res.remember) : []
        if (!added.length) return
        try {
          await settings.save({ ...s, mappings: [...s.mappings, ...added] })
          log('info', `Запомнено сопоставлений: ${added.length}.`)
        } catch (err) {
          // Копии и письма уже готовы: ошибка памяти не отменяет этап.
          log('error', `Не удалось запомнить сопоставления: ${(err as Error).message}`)
        }
      }),

    /** Этап B: отчёты ОБЩАЯ и ДЗ и письма о дате оплаты. */
    build: () =>
      exclusive(async () => {
        const res = await buildReports(settings.get(), log)
        replaceLetters('B', res.letters)
        files = res.files
      }),

    letter: (id: string) => letters.find((l) => l.id === id),
  }
}
