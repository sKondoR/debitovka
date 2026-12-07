import type { Notice, Proposal } from '../domain/check'
import type { Letter } from '../domain/letters'
import type { Mapping, Settings } from '../domain/types'
import type { Books } from './books'
import type { CompareView, ManualReports } from './compare'
import { compareReports } from './compare'
import type { Log } from './io'
import type { Prepared } from './stages'
import { applyCheck, buildReports, builtReports, resetReports, runCheck } from './stages'

/** Итог проверки этапа A для экрана одобрения. */
export interface CheckView {
  /** Номер проверки за сессию: новая проверка — новый экран одобрения с отмеченными предложениями. */
  run: number
  managers: {
    managerId: string
    managerName: string
    proposals: Proposal[]
    notices: Notice[]
    missingCount: number
    greyCount: number
  }[]
}

/** Что показывает окно: экран одобрения (до одобрения), письма обоих этапов, отчёты и идёт ли этап. */
export interface SessionState {
  check: CheckView | null
  letters: Letter[]
  /** Отчёты за дату отчёта в папке результатов — по диску: после перезапуска и после сбоя этапа B тоже. */
  reports: string[]
  /** Идёт этап или сверка: окно не даёт начать другой. */
  running: boolean
}

/** Настройки для сессии: текущие и память сопоставлений (application/settings.ts). */
export interface SessionSettings {
  get(): Settings
  /** Одобренные пары — в память сопоставлений. Возвращает добавленные. */
  remember(pairs: Mapping[]): Mapping[]
}

export interface SessionDeps {
  settings: SessionSettings
  books: Books
  log: Log
  /** Новое состояние для окна: в начале и в конце каждого этапа и сверки (даже при ошибке) и по refresh. Других путей у состояния к окну нет. */
  onState?: (state: SessionState) => void
}

const view = (prepared: Prepared[], run: number): CheckView => ({
  run,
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
export function createSession({ settings, books, log, onState }: SessionDeps) {
  // Этап A: проверка до одобрения и письма. Этап B: письма о дате оплаты; файлы отчётов — на диске.
  let prepared: Prepared[] | null = null
  let lettersA: Letter[] = []
  let lettersB: Letter[] = []
  let running = false
  let checkRun = 0

  const letters = () => [...lettersA, ...lettersB]
  const snapshot = () => ({ check: prepared && view(prepared, checkRun), letters: letters(), running })
  const state = async (): Promise<SessionState> => ({ ...snapshot(), reports: await builtReports(books, settings.get()) })
  // Состояние снимается в момент события, с диска дочитываются только отчёты. Окну — по порядку: позднее не обгонит раннее.
  let published = Promise.resolve()
  const publish = () => {
    if (!onState) return
    const snap = snapshot()
    const s = settings.get()
    // Сбой одного события не обрывает цепочку: следующие состояния дойдут до окна.
    published = published
      .then(async () => onState({ ...snap, reports: await builtReports(books, s) }))
      .catch((err: unknown) => log('error', `Состояние этапов не передано окну: ${(err as Error).message}`))
  }
  const locked = async <T>(fn: () => Promise<T>): Promise<T> => {
    if (running) throw new Error('Подождите: предыдущий этап ещё выполняется.')
    running = true
    publish()
    try {
      return await fn()
    } finally {
      running = false
      publish()
    }
  }

  return {
    state,
    /** Состояние — окну заново: сменились дата отчёта или папка результатов, отчёты на диске другие. */
    refresh: publish,

    /** Этап A, шаг 1. Сброс этапа B — только после удачной проверки: при ошибке отчёты остаются. */
    check: () =>
      locked(async () => {
        const s = settings.get()
        const next = await runCheck(books, s, log)
        await resetReports(books, s, log)
        lettersB = []
        prepared = next
        checkRun++
      }),

    /** Этап A, шаг 2: копии и письма по одобренным предложениям (ids), новые пары — в память. */
    approve: (ids: string[]) =>
      locked(async () => {
        if (!prepared?.length) throw new Error('Сначала нажмите «Проверить файлы менеджеров».')
        const res = await applyCheck(books, prepared, new Set(ids), settings.get(), log)
        prepared = null
        lettersA = res.letters
        const added = settings.remember(res.remember)
        if (added.length) log('info', `Запомнено сопоставлений: ${added.length}.`)
      }),

    /** Этап B: отчёты по каталогу REPORTS и письма о дате оплаты. */
    build: () =>
      locked(async () => {
        lettersB = await buildReports(books, settings.get(), log)
      }),

    letter: (id: string) => letters().find((l) => l.id === id),

    /** Сверка отчётов за дату отчёта с ручными отчётами клиента; mark — покрасить различия в копиях. Состояние этапов не меняет. */
    compare: (manual: ManualReports, mark: boolean): Promise<CompareView> => locked(() => compareReports(books, settings.get(), manual, mark, log)),
  }
}
