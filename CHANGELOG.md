# Changelog

Формат — [Keep a Changelog](https://keepachangelog.com/ru/1.1.0/), версии — [SemVer](https://semver.org/lang/ru/).

## [0.1.1] — 2026-12-20

Первый публичный релиз в npm (`infobus-kz@0.1.1`). Версия 0.1.0 осталась в
реестре как промежуточная: npm отдал её как «staged» при первой попытке
публикации, поэтому тег и `latest` указывают на 0.1.1. Отпечатков provenance у
локальной публикации нет — подпись появится у следующего релиза из CI
(`npm publish --provenance` в `release.yml`).

## [0.1.0] — 2026-12-20

Первая версия.

### Added

- Клиент `InfobusClient` — 20 методов на 18 публичных путях infobus.kz: страны,
  города и их карточки, маршруты, остановки маршрута и города, телеметрия
  бортов, прогноз прибытия, поиск пути между точками, счётчики, статистика
  просмотров, языковые бандлы, ссылка на HTML-табло и экспериментальный слой
  перекрытий.
- Типы ровно в том виде, в каком их отдаёт сервер: имена полей не
  переименовываются, `null` остаётся `null`, единицы измерения — в JSDoc.
- Ошибки: `InfobusError`, `InfobusApiError` с полями `status`, `code`, `detail`,
  `url`, `body` и `InfobusParseError` для нечитаемого тела ответа.
- Опциональный кэш справочных ответов: TTL, лимит записей, LRU-вытеснение,
  `cacheStats()` и `clearCache()`. Живые данные не кэшируются никогда.
- Опциональные повторы идемпотентных GET: экспоненциальный backoff, jitter,
  `Retry-After` (в пределах `maxDelayMs`) и отмена по сигналу. POST в чужую
  аналитику не повторяется.
- Опциональные хуки жизненного цикла запроса — `onRequest`, `onResponse`,
  `onError`: логирование, метрики и трейсинг без обёрток вокруг клиента.
- Подпуть `infobus-kz/contracts`: `withContracts` — надстройка Design by
  Contract с режимами `strict`/`warn`/`audit`/`off` и фильтрами `only`/`skip`.
  Живёт на необязательном peer-пакете `@bejiihiu/design-contracts` и в сборку
  ядра не попадает.
- Утилиты `parseLocation`, `formatLocation`, `formatPrediction`,
  `formatLastSync`, `formatLastSyncIso`, `parseProperties`, `getMessage`.
- Тесты: юнит-тесты на записанных фикстурах (`npm test`, сеть не нужна),
  компиляционные тесты публичного API (`npm run test:types`) и живой прогон
  против настоящего сервиса под `INFOBUS_LIVE=1` (`npm run test:live`).
- Бенчмарки слоёв SDK на `tinybench` (`npm run bench`).
- Скрипты: `scripts/live-smoke.mjs` — смоук собранного пакета против живого
  API; `scripts/drift-check.mjs` — сверка путей клиента с OpenAPI-спекой;
  `scripts/size.mjs` — размер точек входа с порогом gzip; `scripts/check-package.mjs`
  — содержимое tarball перед публикацией.
- Примеры в `examples/`: quickstart, табло остановки, карта маршрута, поиск
  остановки, путь между точками, контракты, Cloudflare Workers и Deno.
- Документация в `docs/`: эндпоинты с подводными камнями, типы, ошибки,
  рецепты, кэш, повторы, хуки, контракты, совместимость с рантаймами, дрейф
  спецификации, зависимости, размер бандла, бенчмарки и порядок публикации.
- CI: матрица Node `22 / 24 / latest` (typecheck, lint, prettier, тесты, тесты
  типов, сборка, размер, `npm pack`), ежедневный живой смоук по расписанию,
  typedoc на GitHub Pages. Отдельный release-workflow по тегу `v*` и Dependabot
  для зависимостей и GitHub Actions.

### Changed

- `engines.node` — `>=22.18`: минимум, на котором собирается инструментарий
  (tsup 9) и на котором гоняется CI.
- Метаданные пакета указывают на репозиторий GitHub (`repository`, `homepage`,
  `bugs`), публикация идёт с `publishConfig.provenance`.
- Релиз выходит по тегу `v*`: workflow сверяет тег с `version`, прогоняет
  проверки и сборку, публикует с provenance и создаёт GitHub Release с секцией
  из этого файла.
- Ноль рантайм-зависимостей, сборка ESM + CJS с типами (`.d.ts` / `.d.cts`).

### Fixed

- В npm-tarball попадают все файлы, на которые ссылается README: `docs/`,
  `CONTRIBUTING.md`, `ARCHITECTURE.md`, `CHANGELOG.md`, `README.ru.md`. Список
  `files` и проверка `scripts/check-package.mjs` держат их на месте.
- Сообщение об отсутствии `fetch` больше не обещает Node 18: пакет требует
  Node 22.18+.
