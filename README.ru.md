[![README in English](https://img.shields.io/badge/README-in_English-blue)](README.md)

<p align="center"><img src="https://raw.githubusercontent.com/Unoffical-infobus/.github/main/profile/assets/icon.png" alt="Infobus" width="96" height="96"></p>

# infobus-kz

Типизированный клиент публичного API [infobus.kz](https://infobus.kz) — онлайн-мониторинг общественного транспорта Казахстана: маршруты, остановки, прогнозы прибытия, построение пути. Неофициальный: пакет не аффилирован с KazInterSoft и infobus.kz.

[![CI](https://github.com/Unoffical-infobus/typescript-sdk/actions/workflows/ci.yml/badge.svg)](https://github.com/Unoffical-infobus/typescript-sdk/actions/workflows/ci.yml)
[![npm version](https://img.shields.io/npm/v/infobus-kz)](https://www.npmjs.com/package/infobus-kz)
[![License: MIT](https://img.shields.io/badge/License-MIT-green.svg)](LICENSE)

Клиент — тонкая обёртка над 18 эндпоинтами: что ответил сервер, то и вернулось. Кэш и повторы — опциональные, по умолчанию выключены; поля не переименовываются. Типы сняты с живых ответов сервиса, каждый эндпоинт покрыт тестами на записанных ответах.

## Установка

Публикация в npm готовится. Пока она не вышла, ставьте из git:

```bash
npm i github:Unoffical-infobus/typescript-sdk
```

Как только пакет опубликуют — `npm i infobus-kz`, и в коде ничего менять не
нужно: импорты остаются `infobus-kz` и `infobus-kz/contracts`.

## Быстрый старт

```ts
import { InfobusClient } from "infobus-kz";

const client = new InfobusClient({
  // все поля необязательны: baseUrl https://infobus.kz, timeoutMs 15000, lang "ru"
});

// Все города одним запросом
const cities = await client.allCities();
console.log(cities.map((c) => `${c.id} — ${c.name}`));

// Семей (cityId 6): маршруты, живые борта, прогноз прибытия на остановку
const routes = await client.routes(6);
const route = routes.find((r) => r.busreportRouteId === 15);

const buses = await client.busses(6, 15);
for (const bus of buses) {
  console.log(bus.name, `${bus.speed} км/ч`, bus.offline ? "офлайн" : "на линии");
}

// Кто подъезжает к остановке 472 (секунды до прибытия)
const arrivals = await client.prediction(6, 472);
for (const row of arrivals.sort((a, b) => a.prediction - b.prediction)) {
  console.log(row.routeId, Math.ceil(row.prediction / 60), "мин");
}
```

Тот же код работает в Cloudflare Workers и Deno — клиент берёт `fetch` платформы. Конфиг позволяет подставить и свой транспорт:

```ts
const client = new InfobusClient({
  baseUrl: "https://infobus.kz",
  fetch: (url, init) => fetch(url, init), // любой (url, init) => Promise<Response>
});
```

## API

Методы повторяют эндпоинты один к одному. `lang` в сигнатурах по умолчанию берётся из конфига; на ответы он не влияет (см. ниже).

| Метод | HTTP-путь | Возвращает | Подводные камни |
|---|---|---|---|
| `countries(lang?)` | `GET /api/countries` | `Country[]` | 4 записи; `id: 4` («Организации») — служебный раздел, а не страна |
| `cities(countryId, lang?)` | `GET /api/countries/{countryId}/cities` | `City[]` | Неизвестная страна → `[]`, а не 404; порядок не гарантирован |
| `allCities(lang?)` | `GET /cities` | `CityDetail[]` | Один запрос вместо обхода стран; кэшируйте, меняется редко |
| `city(cityId, lang?)` | `GET /cities/{cityId}` | `CityDetail` | Несуществующий город → 404; `message` бывает с HTML — вставляйте как разметку, без скриптов |
| `routes(cityId, lang?)` | `GET /cities/{cityId}/routes` | `Route[]` | Тяжёлый: сотни КБ на город; ключ для подпутей — `busreportRouteId`, не `id`; `routeNumber` — строка (`"1"`, `"А-Ш"`) |
| `routeStations(cityId, routeId, lang?)` | `GET /cities/{cityId}/routes/{routeId}/stations` | `Station[]` | Оба направления в одном массиве — делите по `directionForward`; `sequenceNumber` непрерывный по всему массиву |
| `stationCatalog(cityId, lang?)` | `GET /cities/{cityId}/stations` | `CityStation[]` | Серверного поиска нет — качайте один раз и фильтруйте локально; у части записей `lat: 0, lon: 0` |
| `routesAtStation(cityId, stationId)` | `GET /cities/{cityId}/stations/{stationId}/routesatstation` | `number[] \| null` | `null` для неизвестной остановки — не то же, что `[]`; проверяйте `Array.isArray()` |
| `busses(cityId, routeId)` | `GET /cities/{cityId}/routes/{routeId}/busses` | `Bus[]` | Единственный живой эндпоинт, опрашивайте раз в 10–15 с; `lat: 0, lon: 0` — нет GPS-фикса; пустой массив — норма |
| `routeAmount(cityId)` | `GET /cities/{cityId}/routeamount` | `number` | Голое число в теле, не объект; неизвестный город → `0`, это не ошибка |
| `busAmounts(cityId)` | `GET /cities/{cityId}/busamounts` | `Amounts` | `lastSyncAt` — unix-**секунды**; переводите через `formatLastSync` |
| `prediction(cityId, stationId)` | `GET /cities/{cityId}/stations/{stationId}/prediction` | `Prediction[]` | `prediction` — **секунды**, `distance` — метры; `speed: -1` значит «неизвестна»; пустой массив ночью — норма |
| `findPath(cityId, from, to)` | `GET /cities/{cityId}/pathsbwpoints` | `PathOption[]` | Имена query строгие: `sourceLat`, `sourceLng`, `targetLat`, `targetLng`; кривые координаты отсекаются до сети |
| `sendRouteView(input)` | `POST /statistic/add` | `void` | Fire-and-forget аналитика, сервер отвечает `{}` — можно без `await` и без ретраев |
| `sendStationView(input)` | `POST /statistic/add` | `void` | Та же fire-and-forget семантика |
| `messages(lang?)` | `GET /bundle/Messages_{lang}.properties` | `string` | Сырой Java-properties с `\uXXXX`; есть только `ru`, `kk`, `en`, другой суффикс → 404 |
| `messagesParsed(lang?)` | `GET /bundle/Messages_{lang}.properties` | `Record<string, string>` | Набор ключей принадлежит вендору и меняется с его релизами; читайте через `getMessage` |
| `timetableUrl(params)` | `GET {serviceURL}/timetable/?…` | `string` | Только сборка URL, сети нет; HTML-оболочка табло, не JSON |
| `closedRoads(cityId)` | `GET /closedroads/cr/api/v1/roads/` | `Paginated<ClosedRoad>` | `@experimental`: сервис отвечает 404 с 2026-10-12 |
| `transportTypes()` | `GET /closedroads/cr/api/v1/transport-types/` | `Paginated<TransportType>` | `@experimental`: те же 404 |

Формы ответов описаны в [справочнике API](https://github.com/Unoffical-infobus/infobus-kz-unofficial).

## Типы и утилиты

Доменные типы (`Route`, `Bus`, `Prediction`, `CityStation`, …) экспортируются из корня пакета. Для неудобных форм сервера есть хелперы:

```ts
import { parseLocation, formatLocation, formatPrediction, parseProperties } from "infobus-kz";

// route.location — это "lng lat, lng lat": долгота первой, без префикса LINESTRING
const points = parseLocation("80.26137 50.36656, 80.25751 50.36961");
// [{ lat: 50.36656, lng: 80.26137 }, { lat: 50.36961, lng: 80.25751 }]

// обратный отсчёт прибытия так, как его показывает табло вендора
formatPrediction(35); // "35 сек."
formatPrediction(72); // "2 мин."

// бандлы .properties: "ArrivalPoint = \u041F\u0443..." → "Пункт"
const messages = parseProperties(await client.messages("ru"));
```

Также экспортируются `formatLocation`, `formatLastSync`, `formatLastSyncIso`, `getMessage`.

## Ошибки

Иерархия плоская — хватает одного `instanceof`:

```ts
import { InfobusApiError, InfobusError, InfobusParseError } from "infobus-kz";

try {
  await client.city(999999);
} catch (error) {
  if (error instanceof InfobusApiError) {
    // сервер ответил не-2xx или запрос не дошёл (status: 0)
    error.status; // 404; 0 — таймаут или обрыв
    error.code;   // число из {"code":400,...}, если сервер его прислал
    error.detail; // человекочитаемая причина, например "404 page not found"
    error.url;    // абсолютный URL запроса
    error.body;   // сырое тело ответа как есть
  } else if (error instanceof InfobusParseError) {
    // тело пришло, но это не JSON
  } else if (error instanceof InfobusError) {
    // сеть, отмена и всё остальное
  }
}
```

Таймаут приходит как `InfobusApiError` со `status: 0` и `detail` вида `Request timed out after 15000 ms`. Тела ошибок не переписываются: в ошибку кладётся ответ сервера как есть.

## Что важно знать про API

Всё перечисленное — наблюдаемое поведение реального сервиса, а не наши решения:

- **`lang` принимается и игнорируется.** Каждый JSON-эндпоинт принимает `?lang=`, но тела с разными `lang` побайтово равны. Отличается только `/bundle/Messages_{lang}.properties`. Клиент всё равно всегда шлёт согласованный `lang`.
- **`/timetable/` — не JSON.** Это HTML-оболочка табло прибытия: таблицу дорисовывает браузер, раз в 10 секунд дёргая `routesatstation` и `prediction`. Берите эти два эндпоинта напрямую, страницу не парсите.
- **`closedroads` отвечает 404** на все пути с 2026-10-12 (перепроверено 2026-12-20). `closedRoads()` и `transportTypes()` оставлены для полноты контракта и помечены `@experimental`.
- **`routesAtStation` может вернуть `null`** для несуществующей остановки или города — это не то же, что `[]` (остановка есть, маршрутов нет).
- **`routeAmount` — голое число** (`45`), не объект; неизвестный город отвечает `0`, и это не ошибка.
- **Остановки маршрута приходят двумя направлениями в одном массиве** со сквозным `sequenceNumber`; на кольцевых маршрутах одна остановка встречается дважды с тем же `id` — это направления, а не дубли.
- **`stationId` уникален только внутри города.** Стабильный ключ — `{cityId}/{stationId}`.
- **Ответ `routes` весит сотни КБ**, потому что в каждом маршруте лежит вся нитка геометрии. Берите один раз на сессию и держите в памяти; живое положение бортов — это `busses()`, а не `routes()`.
- Аутентификации нет нигде; повторы, кэш ответов и хуки запроса — опциональные и по умолчанию выключены ([docs/retry.md](docs/retry.md), [docs/cache.md](docs/cache.md), [docs/hooks.md](docs/hooks.md)).

## Опциональные runtime-контракты

Клиент доверяет серверу: типы описывают форму ответа, но не проверяют её. Если
нужно падать на кривом аргументе или неожиданном теле, оберните клиент в
`withContracts`. Это отдельная точка входа, которая опирается на необязательный
peer [`@bejiihiu/design-contracts`](https://github.com/bejiihiu/node-contracts),
поэтому ядро остаётся без зависимостей:

```bash
npm i @bejiihiu/design-contracts
```

```ts
import { InfobusClient } from "infobus-kz";
import { withContracts } from "infobus-kz/contracts";

const client = withContracts(new InfobusClient(), { mode: "strict" });

client.prediction(-1, 472);  // PreconditionViolationError, запрос не ушёл
await client.routeAmount(6); // PostconditionViolationError, если в теле не число
```

Режимы: `strict` (по умолчанию — бросает), `warn` и `audit` (зовут `onViolation`
и продолжают), `off`/`silent` (предикаты не выполняются вовсе). `only` и `skip`
выбирают, какие методы оборачивать. Полная таблица инвариантов, стоимость
проверок и ограничения — в [docs/contracts.md](docs/contracts.md).

## Опциональный кэш ответов

Справочные данные (`countries`, `cities`, `allCities`, `city`, `routes`,
`stationCatalog`, `messages`, `messagesParsed`) можно кэшировать в памяти. По
умолчанию кэш выключен; при включении он трогает только эти методы:

```ts
const client = new InfobusClient({ cache: { ttlMs: 10 * 60_000, maxEntries: 50 } });

await client.routes(6); // сеть
await client.routes(6); // из кэша, без запроса
client.cacheStats();    // { size: 1 }
client.clearCache();
```

По умолчанию TTL — 10 минут, до 100 записей, вытеснение по LRU. Живые данные —
`busses`, `prediction`, `routesAtStation`, `busAmounts`, `routeAmount`,
`findPath`, `closedRoads`, `transportTypes` — не кэшируются никогда, даже если
перечислить их в `methods`: устаревшее положение бортов выглядит как рабочий
трекер, который врёт. Кэш живёт на экземпляре клиента, хранит значения по
ссылке (не мутируйте ответы) и не запоминает ошибки. Полный гайд —
[docs/cache.md](docs/cache.md).

## Опциональные повторы

GET-запросы можно повторять с экспоненциальной задержкой и разбросом. По
умолчанию выключено:

```ts
const client = new InfobusClient({ retry: { retries: 2 } });

await client.routes(6); // 503 → ещё попытка, потом ещё одна
```

Повторяются только `get`/`getText`. Поводом служат `429`, `5xx`, `status: 0`
(таймаут) и обрыв соединения; `400`/`401`/`403`/`404` и не-JSON тело — никогда.
`Retry-After` учитывается, но обрезается потолком `maxDelayMs` (по умолчанию 5 с),
а `POST /statistic/add` (`sendRouteView`, `sendStationView`) не повторяется вовсе:
он не идемпотентен.
По умолчанию задержка 200 мс, рост ×2, потолок 5 с, jitter `equal`. Повторы идут
внутри загрузки кэша, поэтому кэшируется только успешный ответ. Полный гайд —
[docs/retry.md](docs/retry.md).

## Опциональные хуки запроса

Три хука закрывают жизненный цикл запроса — логи, метрики и трейсы без обёрток
вокруг клиента. По умолчанию выключены:

```ts
const client = new InfobusClient({
  hooks: {
    onRequest: ({ method, url, attempt }) => log.debug({ method, url, attempt }, 'запрос'),
    onResponse: ({ status, durationMs, cached }) => metrics.timing('infobus', durationMs, { status, cached }),
    onError: ({ url, error }) => log.warn({ err: error, url }, 'запрос упал'),
  },
});
```

`onRequest` зовётся перед каждой попыткой (повторы в том числе, `attempt` с
единицы), `onResponse` — когда пришёл ответ, и на `2xx`, и на `404`, а `onError`
— когда попытка падает: сеть, таймаут, чтение тела, битый JSON. Попадание в кэш
— это `onResponse` с `cached: true` и `durationMs: 0`, без `onRequest`. Хуки
синхронные и ничего не блокируют: всё, что из них вылетело (включая отказ
асинхронного хука), глотается — упавший логгер не сломает запрос. Полный гайд —
[docs/hooks.md](docs/hooks.md).

## Совместимость

- Node.js ≥ 22.18 (глобальный `fetch`), плюс любой рантайм с fetch-подобной глобальной функцией или инъекцией `fetch`.
- Сборки ESM и CommonJS с TypeScript-декларациями (`dist/index.js`, `dist/index.cjs`, `.d.ts` / `.d.cts`).
- Ноль рантайм-зависимостей. Исключение — `infobus-kz/contracts`: ему нужен явно установленный необязательный peer.
- `fetch` инжектируется через `config.fetch` — для тестов, воркеров и прокси.

## Разработка

```bash
npm ci
npm test            # юнит-тесты на фикстурах, без сети
npm run typecheck   # строгий tsc --noEmit
npm run lint        # eslint + typescript-eslint
npm run build       # ESM + CJS + .d.ts через tsup
```

Живые проверки идут в реальный сервис и включаются только явно:

```bash
npm run test:live
```

Скрипт выставляет `INFOBUS_LIVE=1` через `cross-env`, поэтому команда одинаковая
в bash, cmd и PowerShell. Чтобы прогнать тест против другого хоста, задайте
базовый URL сами:

```bash
npx cross-env INFOBUS_LIVE=1 INFOBUS_BASE_URL=https://infobus.kz vitest run tests/live.test.ts
```

Отдельный смоук по собранному пакету:

```bash
node scripts/live-smoke.mjs
```

Выпуск версии — версия и CHANGELOG, тег, provenance, проверка после публикации и
откат — отдельный чеклист: [RELEASE.md](RELEASE.md).

## Ссылки

- Документация API (источник истины): [Unoffical-infobus/infobus-kz-unofficial](https://github.com/Unoffical-infobus/infobus-kz-unofficial)
- Организация: [Unoffical-infobus](https://github.com/Unoffical-infobus)
- Как внести вклад: [CONTRIBUTING.md](CONTRIBUTING.md)
- Политика безопасности: [SECURITY.md](SECURITY.md)

## Дисклеймер

Это независимый неофициальный проект. Он не аффилирован с KazInterSoft и администрацией infobus.kz и не поддерживается вендором; данные и товарные знаки принадлежат их правообладателям. Используйте в соответствии с условиями исходного сервиса.

## Лицензия

[MIT](LICENSE)
