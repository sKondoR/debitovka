# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Что это

«Дебиторка» — десктопное приложение Electron для Windows. Оно проверяет файлы менеджеров (`.xlsx`) по выгрузкам 1С и собирает два отчёта для начальства: ОБЩАЯ и ДЗ. Письма менеджерам открываются черновиком в Outlook.

Правила задач, термины и раскладка отчётов описаны в `docs/SPEC.md`. Это главный источник требований. Термины (Этап A/B, задачи 1–5, Исправленная копия, Дата отчёта, Серая строка, Сессия этапов) — в SPEC §2. Интерфейс, справка, комментарии и сообщения лога — на русском.

## Команды

Менеджер пакетов — pnpm.

```sh
pnpm test                       # vitest run, все тесты
pnpm vitest run src/domain/check.test.ts -t "задача 3"   # один файл / один тест по имени
pnpm typecheck                  # tsc --noEmit
pnpm build                      # Vite (окно → dist/ui) + esbuild (main и preload → dist/electron)
pnpm start                      # сборка и запуск Electron
pnpm dist                       # установщик NSIS в release/
node scripts/make-demo.mjs      # демо-файлы двух менеджеров в demo/ для ручной проверки
```

Линтера и форматтера в проекте нет. Проверка — `pnpm typecheck`, `pnpm test` и `pnpm build`. Сборка падает, если React Compiler не может скомпилировать компонент (`panicThreshold: 'all_errors'` в `vite.config.ts`).

Unit-тесты domain лежат рядом с модулем (`check.ts` → `check.test.ts`). Общие заготовки строк и шапок — в `domain/test-fixtures.ts`. Тесты запускайте из корня репозитория. Они берут шаблоны и образцы из `refs files/` через `process.cwd()`. Сквозные тесты пишут xlsx во временную папку ОС.

## Архитектура

```
ui (React) ──IPC──► electron/main.ts ──► application/session.ts ──► application/stages.ts ──► domain (чистая логика)
  TasksPage           тонкий адаптер       сессия этапов: состояние,   чтение/запись файлов        check, stage-a, stage-b,
  рисует SessionState                      сброс этапа B, память        resultsFolder               rows, report, letters, files
                                           сопоставлений                      │
                                                                              └──► infra: xlsx (exceljs), files, outlook, settings-store
```

- **domain** — толстый слой: все правила и сообщения о данных файлов (`Diagnostic`). `application` и `infra` читают и пишут файлы и передают эти сообщения в лог. В `application` остаются только сообщения о ходе этапа, о предусловиях (папки, шаблоны, список менеджеров) и об ошибках чтения и записи. Новое правило или новое сообщение о данных кладите в domain и покрывайте unit-тестом.
- **domain** не вызывает API Excel, Electron и файловой системы. Шов с Excel — `GridRow[]`: `infra/xlsx.readSheet` отдаёт непустые строки листа, а `rows.managerTable` / `rows.oneCTable` находят шапку, сопоставляют колонки (`columns.matchHeaders`, эталоны `MANAGER_COLUMNS` / `ONEC_COLUMNS`, память сопоставлений) и разбирают строки заказов.
- **Файлы**: `files.matchFile` выбирает файл менеджера по фамилии (SPEC §5.1), `files.orphanFiles` находит файлы без карточки. `stage-a.pairFiles` и `stage-b.findCopies` применяют их ко всем менеджерам. `infra/files.readFolder` только читает имена в папке.
- **Этап A** (задачи 1–3): `check.checkManager` находит предложения (`Proposal`, с флажком на экране одобрения) и уведомления (`Notice`, с уровнем `info`/`warn`). `check.planEdit` по одобренным id строит правки копии и разделы письма. Id предложений зависят от порядка генерации, поэтому сессия держит результат проверки в памяти до одобрения. `stage-a.reviewCheck` решает, идёт ли менеджер на экран одобрения, и готовит сообщения лога; `stage-a.greyLog` — отчёт о серых строках.
- **Этап B** (задачи 4–5): `stage-b.planStageB` — чистое ядро. Из строк исправленных копий оно строит планы листов ОБЩАЯ и ДЗ (`report.planSheet` / `planCustomers`: все суммы — формулы Excel), письма о дате оплаты и сообщения для лога. `stage-b.copyFromTable` проверяет колонки копии. `stages.buildReports` только читает копии и пишет файлы по шаблонам (`infra/xlsx.writeReport`).
- **Сессия этапов** (`application/session.ts`) — единственное место состояния этапов, пока открыто окно. Новая проверка сбрасывает этап B: удаляет отчёты за дату отчёта и письма о дате оплаты. Этапы не идут параллельно. Каждый этап возвращает `SessionState`, окно его только показывает. Новые правила состояния кладите сюда, а не в `main.ts` или `TasksPage`.
- **Письма**: реестр `letters.SECTIONS` хранит заголовок, колонки таблицы и шаблон по умолчанию каждого раздела. Порядок ключей — порядок разделов в письме и на вкладке «Конфиг». Новый раздел — новая запись здесь и ключ в `SectionKey`. `check`/`stage-b` отдают только строки таблиц. Outlook открывается через COM из PowerShell (`infra/outlook.ts`). Если COM недоступен, `main.ts` кладёт письмо в буфер обмена и открывает `mailto:`.
- **Папка результатов**: `<результаты>/<ДД.ММ.ГГГГ>/` содержит `менеджеры/` (исправленные копии), `ОБЩАЯ ДЗ <дата>.xlsx`, `ДЗ <дата>.xlsx` и `лог.txt`. Имена строит `files.resultNames`, полные пути — `stages.resultsFolder`.
- **Настройки** лежат в одном JSON в `userData` (`infra/settings-store.ts`, атомарная запись). Новые поля получают значения по умолчанию в `domain/settings.mergeSettings`. Окно держит свою копию настроек и сохраняет её с задержкой 500 мс (`ui/App.tsx`). Сессия дописывает память сопоставлений сама и возвращает окну только новые пары (`SessionState.remembered`).
- **IPC**: каналы перечислены в `electron/api.ts` (`AppApi`), их пробрасывает `electron/preload.ts`. Окно импортирует из `application`/`electron` только типы.

## Соглашения

- Приложение никогда не меняет исходные файлы менеджеров и 1С. Правки идут в копию в папке результатов.
- Дата без времени — строка `IsoDate` («2026-12-05»). В Excel её пишет `values.excelDate` (полночь UTC), а показывает пользователю `values.formatDate` («05.12.2026»). Суммы для писем и экрана форматирует `values.formatMoney`.
- `tsconfig`: `strict`, `noUncheckedIndexedAccess`, `verbatimModuleSyntax`. Импорт только типов пишите как `import type`.
- Справка «?» у полей и заголовков: тексты в `ui/help-texts.ts`, формат «Зачем / Как заполнять / Пример».
- Дизайн и стили (`ui/styles.css`, `Help.tsx`) взяты из соседнего проекта `_seo-factory`.
- В `refs files/` лежат реальные образцы клиента: шаблоны ОБЩАЯ и ДЗ, файл менеджера, выгрузка 1С. На них опираются тесты и `make-demo.mjs`.
