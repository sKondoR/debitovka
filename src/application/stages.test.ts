import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { defaultSettings } from '../domain/settings'
import { MANAGER_HEADERS, ONEC_HEADERS, sheet } from '../domain/test-fixtures'
import type { LogLevel, Settings } from '../domain/types'
import { createBooks } from './books'
import { resultsFolder } from './results'
import { createSession } from './session'
import { applyCheck, buildReports, builtReports, resetReports, runCheck } from './stages'
import { testDisk } from './test-disk'

const ROOT = join('/', 'data')
const managerSheet = (name: string, number: string) => sheet([MANAGER_HEADERS, [name, number, 'Альфа, ООО', 'руб.', 1000, 0, null, null, null, null, null, '']])
const oneCSheet = (number: string) => sheet([ONEC_HEADERS, ['Да', 'Альфа, ООО', number, 'Нет', 'Нет', 'руб.', 0, 0, 1000, 1000, null]])

/** Этапы на диске в памяти; extra — ещё файлы (путь от ROOT → лист). track пишет список отчётов приложения в s, как владелец настроек. */
function setup(extra: Record<string, ReturnType<typeof sheet>> = {}) {
  const s: Settings = defaultSettings()
  s.reportDate = '2026-12-05'
  s.paths = {
    managersDir: join(ROOT, 'managers'),
    oneCDir: join(ROOT, '1c'),
    resultsDir: join(ROOT, 'out'),
    templateGeneral: join(ROOT, 'ОБЩАЯ.xlsx'),
    templateDebt: join(ROOT, 'ДЗ.xlsx'),
  }
  s.managers = [
    { id: 'm1', lastName: 'Иванов', firstName: 'Иван', email: '', manualPay1C: false },
    { id: 'm2', lastName: 'Петров', firstName: 'Пётр', email: '', manualPay1C: false },
  ]
  const folder = resultsFolder(s)
  const t = testDisk({
    [join(s.paths.managersDir, 'Иванов ДЗ.xlsx')]: managerSheet('Иванов Иван', 'А-1'),
    [join(s.paths.managersDir, 'Петров ДЗ.xlsx')]: managerSheet('Петров Пётр', 'Б-1'),
    [join(s.paths.oneCDir, 'Иванов 1С.xlsx')]: oneCSheet('А-1'),
    [join(s.paths.oneCDir, 'Петров 1С.xlsx')]: oneCSheet('Б-1'),
    [s.paths.templateGeneral]: [],
    [s.paths.templateDebt]: [],
    [join(folder.copies, 'Иванов ДЗ.xlsx')]: managerSheet('Иванов Иван', 'А-1'),
    [join(ROOT, 'out', 'readme.txt')]: [],
    ...Object.fromEntries(Object.entries(extra).map(([name, rows]) => [join(ROOT, name), rows])),
  })
  const lines: [LogLevel, string][] = []
  const log = (l: LogLevel, text: string) => void lines.push([l, text])
  const [general, debt] = folder.reports.map((r) => r.path) as [string, string]
  const track = (paths: string[]) => void (s.appReports = paths)
  const settings = { get: () => s, remember: () => [], setAppReports: track }
  return { s, t, books: createBooks(t.disk), log, lines, folder, general, debt, track, settings }
}

describe('раскладка результатов', () => {
  it('в папке результатов только отчёты; копии, сверка и лог — уровнем выше', () => {
    const { folder } = setup()
    expect([folder.dir, folder.copies, folder.compare, folder.log]).toEqual([join(ROOT, 'out'), join(ROOT, 'менеджеры исправленные'), join(ROOT, 'сверка'), join(ROOT, 'лог.txt')])
    expect(folder.reports.map((r) => r.path)).toEqual([join(ROOT, 'out', 'ОБЩАЯ ДЗ 05.12.2026.xlsx'), join(ROOT, 'out', 'ДЗ 05.12.2026.xlsx')])
  })
})

describe('этапы на диске в памяти: ошибки файлов', () => {
  it('нечитаемый файл менеджера — ошибка в логе, остальные менеджеры проверяются', async () => {
    const { s, t, books, log, lines } = setup()
    t.fail(join(s.paths.managersDir, 'Петров ДЗ.xlsx'), 'EACCES')
    const prepared = await runCheck(books, s, log)
    expect(prepared.map((p) => p.manager.id)).toEqual(['m1'])
    expect(lines.find(([l]) => l === 'error')?.[1]).toMatch(/^Петров Пётр: Не удалось прочитать .*Петров ДЗ\.xlsx: EACCES/)
  })

  it('копия открыта в Excel — понятная ошибка, копии других менеджеров пишутся', async () => {
    const { s, t, books, log, lines, folder } = setup()
    const prepared = await runCheck(books, s, log)
    t.fail(join(folder.copies, 'Петров ДЗ.xlsx'), 'EBUSY')
    await applyCheck(books, prepared, new Set(), s, log)
    expect(t.written(join(folder.copies, 'Иванов ДЗ.xlsx'))).toBeDefined()
    expect(lines.some(([l, text]) => l === 'error' && text.startsWith('Петров Пётр: Не удалось записать') && text.includes('файл открыт в Excel'))).toBe(true)
  })

  it('одобрение: новая копия не записана, а старая осталась — предупреждение, что она попадёт в отчёты', async () => {
    const { s, t, books, log, lines } = setup({ 'менеджеры исправленные/Петров ДЗ.xlsx': managerSheet('Петров Пётр', 'Б-1') })
    t.fail(join(s.paths.managersDir, 'Петров ДЗ.xlsx'), 'EACCES')
    const prepared = await runCheck(books, s, log)
    await applyCheck(books, prepared, new Set(), s, log)
    expect(lines.filter(([l]) => l === 'warn').map(([, text]) => text)).toContainEqual(expect.stringMatching(/^Петров Пётр: новая копия не записана, осталась копия от прошлой проверки/))
    expect(lines.some(([, text]) => text.startsWith('Иванов Иван: новая копия не записана'))).toBe(false)
  })

  it('этап B: ДЗ открыт в Excel — понятная ошибка, ОБЩАЯ уже на диске', async () => {
    const { s, t, books, log, general, debt, track } = setup()
    t.fail(debt, 'EBUSY')
    await expect(buildReports(books, s, log, track)).rejects.toThrow(`Не удалось записать ${debt}: файл открыт в Excel. Закройте его и повторите.`)
    expect(await builtReports(books, s)).toEqual([general])
  })

  it('этап B: нет шаблона — ошибка до записи', async () => {
    const { s, books, log, track } = setup()
    s.paths.templateDebt = join(ROOT, 'нет.xlsx')
    await expect(buildReports(books, s, log, track)).rejects.toThrow(`Не найден шаблон ДЗ: ${s.paths.templateDebt}`)
    expect(await builtReports(books, s)).toEqual([])
  })

  it('этап B: один комплект — свои отчёты прошлой даты удалены, открытый в Excel — предупреждение, чужой файл не тронут', async () => {
    const files = { 'out/ОБЩАЯ ДЗ 04.12.2026.xlsx': [], 'out/ДЗ 04.12.2026.xlsx': [], 'out/ДЗ 03.12.2026.xlsx': [] }
    const { s, t, books, log, lines, general, debt, track } = setup(files)
    const [oldGeneral, oldDebt, foreign] = Object.keys(files).map((f) => join(ROOT, f)) as [string, string, string]
    s.appReports = [oldGeneral, oldDebt]
    expect(await builtReports(books, s)).toEqual([oldGeneral, oldDebt])
    t.fail(oldDebt, 'EBUSY')
    await buildReports(books, s, log, track)
    expect(await builtReports(books, s)).toEqual([general, debt, oldDebt])
    expect(await books.exists(foreign)).toBe(true)
    expect(lines).toContainEqual(['info', `Удалён отчёт прошлой даты: ${oldGeneral}.`])
    expect(lines.some(([l, text]) => l === 'warn' && text.startsWith(`Не удалось удалить ${oldDebt}: файл открыт в Excel`))).toBe(true)
  })

  it('сброс этапа B: отчёт открыт в Excel — ошибка, проверка не начинается', async () => {
    const { s, t, books, log, general, track } = setup()
    await buildReports(books, s, log, track)
    t.fail(general, 'EBUSY')
    await expect(resetReports(books, s, log, track)).rejects.toThrow(`Не удалось удалить ${general}: файл открыт в Excel`)
  })

  it('сессия: этап B упал на ДЗ — окно видит ОБЩАЯ на диске и конец этапа', async () => {
    const { t, books, log, general, debt, settings } = setup()
    const states: { running: boolean; reports: string[] }[] = []
    const session = createSession({ settings, books, log, onState: (st) => states.push(st) })
    t.fail(debt, 'EBUSY')
    await expect(session.build()).rejects.toThrow(/файл открыт в Excel/)
    await expect.poll(() => states.length).toBe(2)
    expect(states.map((st) => [st.running, st.reports])).toEqual([
      [true, []],
      [false, [general]],
    ])
  })

  it('сессия: сбой одного события не обрывает следующие', async () => {
    const { books, log, lines, settings } = setup()
    const states: boolean[] = []
    const onState = (st: { running: boolean }) => {
      if (!states.length) {
        states.push(st.running)
        throw new Error('окно закрыто')
      }
      states.push(st.running)
    }
    const session = createSession({ settings, books, log, onState })
    await session.build()
    await expect.poll(() => states).toEqual([true, false])
    expect(lines).toContainEqual(['error', 'Состояние этапов не передано окну: окно закрыто'])
  })
})
