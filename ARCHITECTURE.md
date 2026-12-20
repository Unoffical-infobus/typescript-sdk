# Архитектура

Пакет — тонкая обёртка над публичным API `infobus.kz`: кроме транспорта, разбора
ошибок и утилит своей логики нет. Ноль рантайм-зависимостей.

## Слои

```
src/core.ts     транспорт: URL, fetch, таймауты, JSON, ошибки, хуки
src/api/*.ts    домены: одна функция = один эндпоинт, первым аргументом HttpCore
src/cache.ts    TTL-кэш и политика: какие методы кэшировать, какие нет
src/retry.ts    политика повторов: backoff, jitter, Retry-After, отмена
src/client.ts   фасад: методы InfobusClient делегируют в api
src/index.ts    единственная точка входа пакета
```

Зависимости идут сверху вниз по этому списку: `index` → `client` → `api` →
`core`. `api` не знает про `client`, `client` не знает про конкретные пути — он
вызывает функцию домена и передаёт `this.core`. Всё, что связано с `fetch`,
таймаутом и телом ответа, живёт в `core.ts`; модуль эндпоинта не открывает
сеть сам. `cache.ts` и `retry.ts` — листья: про транспорт и эндпоинты они не
знают ничего, `client` берёт из первого кэш и политику, `core` — из второго
политику повторов, а из `cache.ts` только тип поля `cache`. `retry.ts`
импортирует `errors.ts` (ему нужно отличать `InfobusApiError` от
`InfobusParseError`) — циклов нет, `errors.ts` не зависит ни от чего.

## Контракт модуля эндпоинта

```ts
// src/api/<area>.ts
export function getRouteAmount(core: HttpCore, cityId: number): Promise<number> {
  return core.get<number>(`/cities/${cityId}/routeamount`);
}
```

- Первый аргумент — `core: HttpCore`, дальше параметры пути, последним может идти
  `lang?: Lang` (по умолчанию `core.config.lang`).
- Возвращается ровно то, что в теле: массив — массив, `null` — `null`, голое
  число — `number`. Никаких обёрток `{ data }` и «нормализации».
- POST — только `core.postForm(path, fields)`: form-urlencoded, ответ не разбирается.
- Модуль не бросает своих исключений: `core` уже поднял
  `InfobusApiError` / `InfobusParseError` / `InfobusError`.
- Типы — в `src/types/<area>.ts` плюс строка ре-экспорта в `src/types/index.ts`.
- Тесты — `tests/<area>.test.ts` на `mockFetch` из `tests/helpers/mockFetch.ts`;
  сети в юнит-тестах нет.
- `src/client.ts` добавляет метод на каждый эндпоинт: JSDoc (что вернётся и на
  что наступить) и один вызов функции домена в теле.

## Нейминг

Функции: `getX` для GET, `sendX` для POST, `buildX` для чистых конструкторов
вроде ссылки на табло. Методы клиента — ресурс: `countries()`, `routes(cityId)`,
`prediction(cityId, stationId)`, `timetableUrl(options)`. Файлы — по области API,
не по эндпоинту. Локальные переменные — camelCase, серверные поля не трогаем.

## Серверный snake_case

Поля остаются как у сервера: `busreportRouteId`, `updated_at`, `routeName`,
`num_stops`, `directionForward`. Переименование ломает сопоставление
«документация ↔ ответ ↔ код» и заставляет держать в голове таблицу
соответствий; с серверными именами ответ сравнивается с
`docs/20-reference` глазами. Исключений нет.

## Модули и эндпоинты

| Модуль | Файлы | Эндпоинты |
|---|---|---|
| geo | `api/geo.ts`, `types/geo.ts` | `/countries`, `/countries/{id}/cities`, `/cities`, `/cities/{id}` |
| routes | `api/routes.ts`, `types/routes.ts` | `/cities/{id}/routes` |
| stations | `api/stations.ts`, `types/stations.ts` | `/cities/{id}/routes/{rid}/stations`, `/cities/{id}/stations`, `/cities/{id}/stations/{sid}/routesatstation` |
| telemetry | `api/telemetry.ts`, `types/telemetry.ts` | `/cities/{id}/routes/{rid}/busses`, `/cities/{id}/routeamount`, `/cities/{id}/busamounts` |
| prediction | `api/prediction.ts`, `types/prediction.ts` | `/cities/{id}/stations/{sid}/prediction` |
| path | `api/path.ts`, `types/path.ts` | `/cities/{id}/pathsbwpoints` |
| stats | `api/stats.ts`, `types/stats.ts` | `POST /statistic/add` (два вида события) |
| i18n | `api/i18n.ts`, `types/i18n.ts` | `/bundle/Messages_{lang}.properties` |
| tools | `api/tools.ts` | `/timetable/` (сборка ссылки), `/closedroads/...` (`@experimental`) |
| utils | `utils/*.ts` | — (`parseLocation`, `formatPrediction`, `parseProperties`, `formatLastSync`) |

## Как добавить эндпоинт

1. Сверить форму ответа с доками и живым запросом.
2. Типы — `src/types/<area>.ts`, ре-экспорт — `src/types/index.ts`.
3. Функция — `src/api/<area>.ts` по контракту выше.
4. Метод — `src/client.ts`, с JSDoc.
5. Тест — `tests/<area>.test.ts`: URL, query, тело, ошибка.
6. `npm run typecheck && npm run lint && npm test && npm run build`.

## Проверки

| Команда | Что проверяет |
|---|---|
| `npm run typecheck` | строгий TS, `noUncheckedIndexedAccess` |
| `npm run lint` | eslint + typescript-eslint |
| `npm test` | юнит-тесты на моках, без сети |
| `npm run test:types` | компиляционные тесты публичного API (`tests/types.test-d.ts`) |
| `npm run build` | ESM + CJS + `.d.ts` / `.d.cts` через tsup |
| `npm run size` | размер точек входа по gzip и brotli, порог на `dist/index.js` |
| `npm run bench` | бенчмарки слоёв на `tinybench`, без сети |
| `npm run test:live` | живой API, только под `INFOBUS_LIVE=1` |
| `node scripts/drift-check.mjs` | набор путей и методов против OpenAPI-спеки |
| `npm run docs` | typedoc из `src/index.ts` |
