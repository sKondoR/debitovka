import type { Notice, Proposal } from '../domain/check'
import type { Letter } from '../domain/letters'
import { toRemember } from '../domain/settings'
import type { Mapping, Settings } from '../domain/types'
import type { ManualReports } from './compare'
import { compareReports } from './compare'
import type { Log } from './io'
import type { Prepared } from './stages'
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
  /** Пары, которые последнее одобрение дописало в память сопоставлений: окно добавляет их к своей копии настроек. */
  remembered: Mapping[]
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

/**
 * Сессия этапов, пока открыто окно: проверка до одобрения, письма и отчёты.
 * Новая проверка сбрасывает этап B: удаляет отчёты и письма о дате оплаты.
 * Этапы и сверка идут по одному: вызов во время другого — ошибка (сверка читает отчёты, которые пишет этап B).
 */
export function createSession(settings: SettingsAccess, log: Log) {
  // Этап A: проверка до одобрения и письма. Этап B: письма о дате оплаты и файлы отчётов.
  let prepared: Prepared[] | null = null
  let lettersA: Letter[] = []
  let stageB: { letters: Letter[]; files: string[] } = { letters: [], files: [] }
  let remembered: Mapping[] = []
  let running = false

  const letters = () => [...lettersA, ...stageB.letters]
  const state = (): SessionState => ({ check: prepared && view(prepared), letters: letters(), files: stageB.files, remembered })
  const locked = async <T>(fn: () => Promise<T>): Promise<T> => {
    if (running) throw new Error('Подождите: предыдущий этап ещё выполняется.')
    running = true
    try {
      return await fn()
    } finally {
      running = false
    }
  }
  const exclusive = (fn: () => Promise<void>): Promise<SessionState> =>
    locked(async () => {
      remembered = []
      await fn()
      return state()
    })

  return {
    /** Этап A, шаг 1. Сброс этапа B — только после удачной проверки: при ошибке отчёты остаются. */
    check: () =>
      exclusive(async () => {
        const s = settings.get()
        const next = await runCheck(s, log)
        await resetReports(s, log)
        stageB = { letters: [], files: [] }
        prepared = next
      }),

    /** Этап A, шаг 2: копии и письма по одобренным предложениям (ids), новые пары — в память. */
    approve: (ids: string[]) =>
      exclusive(async () => {
        if (!prepared?.length) throw new Error('Сначала нажмите «Проверить файлы менеджеров».')
        const res = await applyCheck(prepared, new Set(ids), settings.get(), log)
        prepared = null
        lettersA = res.letters
        // Настройки — после записи копий: клиент мог сохранить правки, пока этап шёл.
        const s = settings.get()
        const added = toRemember(s, res.remember)
        if (!added.length) return
        try {
          await settings.save({ ...s, mappings: [...s.mappings, ...added] })
          remembered = added
          log('info', `Запомнено сопоставлений: ${added.length}.`)
        } catch (err) {
          // Копии и письма уже готовы: ошибка памяти не отменяет этап.
          log('error', `Не удалось запомнить сопоставления: ${(err as Error).message}`)
        }
      }),

    /** Этап B: отчёты ОБЩАЯ и ДЗ и письма о дате оплаты. */
    build: () =>
      exclusive(async () => {
        stageB = await buildReports(settings.get(), log)
      }),

    letter: (id: string) => letters().find((l) => l.id === id),

    /** Сверка отчётов за дату отчёта с ручными отчётами клиента; mark — покрасить различия в копиях. Состояние этапов не меняет. */
    compare: (manual: ManualReports, mark: boolean) => locked(() => compareReports(settings.get(), manual, mark, log)),
  }
}
