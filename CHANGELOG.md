# Changelog

Формат — [Keep a Changelog](https://keepachangelog.com/ru/1.1.0/), версии — [SemVer](https://semver.org/lang/ru/).

## [0.1.0] — 2026-12-20

Первая версия.

### Added

- Клиент `InfobusClient` для 18 публичных эндпоинтов infobus.kz: страны, города,
  маршруты, остановки, телеметрия бортов, прогноз прибытия, поиск пути,
  счётчики, статистика просмотров, языковые бандлы и HTML-табло.
- Типы данных ровно в том виде, в каком их отдаёт сервер (имена полей не
  переименовываются).
- Ошибки: `InfobusError`, `InfobusApiError` с полями `status`, `code`, `detail`,
  `url`, `body` и `InfobusParseError` для нечитаемого тела ответа.
- Утилиты `parseLocation`, `formatLocation`, `formatPrediction`,
  `formatLastSync`, `formatLastSyncIso`, `parseProperties`, `getMessage`.
- Подпуть `infobus-kz/contracts`: `withContracts` — необязательная надстройка
  Design by Contract с режимами `strict`/`warn`/`audit`/`off` и фильтрами
  `only`/`skip`. Живёт на опциональном peer `@bejiihiu/design-contracts` и в
  сборку ядра не попадает.
- Примеры в `examples/`: quickstart, табло остановки, карта маршрута, поиск
  остановки и вариант с контрактами. В npm-пакет не входят.
- Документация в `docs/`: эндпоинты с подводными камнями, типы, ошибки,
  рецепты, контракты и порядок публикации.
- `scripts/live-smoke.mjs` — живой прогон собранного пакета против infobus.kz:
  15 успешных путей и 3 сценария ошибок.
- CI: матрица Node 18/20/22/24 (typecheck, lint, тесты, сборка, `npm pack`),
  ежедневный live smoke по расписанию, typedoc на GitHub Pages.
- Ноль рантайм-зависимостей, сборка ESM + CJS с типами (`.d.ts` / `.d.cts`).

### Changed

- `engines.node` — `>=18.17`: примеры используют `AbortSignal.any`, которого
  нет в 18.0–18.16.
- Метаданные пакета указывают на репозиторий GitHub (`repository`, `homepage`,
  `bugs`), публикация идёт с `publishConfig.provenance`.
- Релиз выходит по тегу `v*`: workflow сверяет тег с `version`, прогоняет
  сборку и проверку tarball, публикует с provenance и создаёт GitHub Release.

### Fixed

- `CHANGELOG.md` и `README.ru.md` не попадали в npm-tarball — список `files`
  исправлен, содержимое пакета проверяет `scripts/check-package.mjs`.
