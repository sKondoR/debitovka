import { needsRates, withLoadedRates } from '../domain/rates'
import { startDay, toRemember } from '../domain/settings'
import type { IsoDate, Mapping, Settings } from '../domain/types'
import type { Log } from './io'
import type { Fetch } from './rates'
import { loadRates } from './rates'

/** Что окно узнаёт о настройках без запроса: правки не от окна, итог записи на диск, загрузка курсов. */
export type SettingsEvent = { kind: 'patch'; patch: Partial<Settings> } | { kind: 'saved'; error: string | null } | { kind: 'rates'; busy: boolean; error: string | null }

export interface SettingsDeps {
  store: { load(): Promise<Settings>; save(s: Settings): Promise<void> }
  today: IsoDate
  fetch: Fetch
  log: Log
  emit: (e: SettingsEvent) => void
  /** Пауза перед записью на диск после последней правки, мс. */
  delay?: number
}

/**
 * Настройки, пока работает процесс, — единственный владелец. Пишут в них три стороны:
 * окно (поля верхнего уровня), сессия этапов (новые пары памяти сопоставлений), загрузка курсов (курсы на дату отчёта).
 * Правка сразу видна этапам, на диск — через delay после последней правки.
 * Правки не от окна уходят окну событием patch: окно не держит своих несохранённых правок, затирать нечего.
 * Остаётся гонка на время доставки IPC: если окно правит то же поле, пока событие patch с этим полем летит в окно,
 * побеждает правка окна, а окно покажет значение из события до следующей правки. Такие поля: память сопоставлений
 * (одобрение) и адрес сервиса курсов (ratesApi приходит целиком с ответом сервиса). Ручные курсы ответ сервиса
 * затирает намеренно: загрузка заменяет курсы на дату отчёта.
 * В новый день дата отчёта становится сегодняшней (startDay).
 */
export async function createSettings(deps: SettingsDeps) {
  const delay = deps.delay ?? 500
  const saved = await deps.store.load()
  let current = startDay(saved, deps.today)
  if (current !== saved) await deps.store.save(current)
  let timer: ReturnType<typeof setTimeout> | null = null
  let saving: Promise<void> = Promise.resolve()
  // Номер последнего запроса курсов. Смена даты отчёта тоже меняет номер: состояние загрузки и ошибку окну даёт только последний запрос.
  let ratesReq = 0

  // Записи идут по одной: хранилище пишет через один и тот же временный файл. Каждая берёт настройки на момент записи.
  const save = () =>
    (saving = saving
      .then(() => deps.store.save(current))
      .then(
        () => deps.emit({ kind: 'saved', error: null }),
        (err: unknown) => deps.emit({ kind: 'saved', error: (err as Error).message }),
      ))
  const schedule = () => {
    if (timer) clearTimeout(timer)
    timer = setTimeout(() => {
      timer = null
      void save()
    }, delay)
  }
  /** Правка не от окна: в память, на диск и окну. */
  const internal = (patch: Partial<Settings>) => {
    current = { ...current, ...patch }
    schedule()
    deps.emit({ kind: 'patch', patch })
  }

  /** Курсы с сервиса на дату отчёта — в поля курсов. force: false — только если на дату отчёта их ещё нет. */
  async function refreshRates(force: boolean) {
    if (!force && !needsRates(current)) return
    const req = ++ratesReq
    const { reportDate: date, ratesApi } = current
    deps.emit({ kind: 'rates', busy: true, error: null })
    try {
      const rates = await loadRates(ratesApi.url, date, deps.fetch, deps.log)
      // Пока шёл запрос, дата отчёта могла смениться: тогда ответ не применяется.
      const next = withLoadedRates(current, date, rates, new Date().toISOString())
      if (next !== current) internal({ rates: next.rates, ratesApi: next.ratesApi })
      if (req === ratesReq) deps.emit({ kind: 'rates', busy: false, error: null })
    } catch (err) {
      if (req !== ratesReq) return
      deps.log('error', (err as Error).message)
      deps.emit({ kind: 'rates', busy: false, error: (err as Error).message })
    }
  }

  return {
    get: () => current,
    /** Правка из окна: изменённые поля верхнего уровня целиком. Новая дата отчёта — курсы на неё, если их ещё нет. */
    change(patch: Partial<Settings>) {
      const dateChanged = patch.reportDate !== undefined && patch.reportDate !== current.reportDate
      current = { ...current, ...patch }
      schedule()
      if (!dateChanged) return
      // Запрос на прежнюю дату больше не про экран: снимаем «идёт загрузка», курсы на новую дату — если их нет.
      ratesReq++
      deps.emit({ kind: 'rates', busy: false, error: null })
      void refreshRates(false)
    },
    /** Одобренные пары — в память сопоставлений: только новые и только при включённой памяти. Возвращает добавленные. */
    remember(pairs: Mapping[]): Mapping[] {
      const added = toRemember(current, pairs)
      if (added.length) internal({ mappings: [...current.mappings, ...added] })
      return added
    },
    /** Отчёты, которые записало приложение: только их сборка и проверка потом удаляют. */
    setAppReports(paths: string[]) {
      internal({ appReports: paths })
    },
    refreshRates,
    /** Отложенную запись — сейчас: перед выходом и в тестах. */
    async flush() {
      if (timer) {
        clearTimeout(timer)
        timer = null
        save()
      }
      await saving
    },
  }
}
