# Примеры

Восемь файлов, один собранный пакет: пять скриптов на Node, два примера под
другие рантаймы (Cloudflare Workers и Deno) и одна страница для браузера.
Каждый файл самодостаточен — его можно скопировать в свой проект и поменять
константы.

## Перед запуском

```bash
npm ci
npm run build
```

Сборка нужна всем восьми: примеры импортируют `../dist/index.js` (а
`contracts.mjs` — ещё и `../dist/contracts/index.js`), а не `src`. Без сборки
Node ответит `ERR_MODULE_NOT_FOUND`, а `cdn.html` не найдёт свой последний
источник. Запускать нужно из корня репозитория:

```bash
node examples/quickstart.mjs
```

## Что внутри

| Файл                                       | Рантайм          | Что показывает                                                                                                                                                                                            | Запросы к API                                 |
| ------------------------------------------ | ---------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------- |
| [quickstart.mjs](./quickstart.mjs)         | Node             | города → маршруты Семея → борта маршрута 15 → прогноз на остановке 472                                                                                                                                    | `allCities`, `routes`, `busses`, `prediction` |
| [station-search.mjs](./station-search.mjs) | Node             | каталог остановок города, нормализация названий, отбрасывание нулевых координат, top-10                                                                                                                   | `stationCatalog`                              |
| [arrival-board.mjs](./arrival-board.mjs)   | Node             | табло остановки: маршруты + прогноз, обновление раз в 10 секунд, выход по Ctrl+C                                                                                                                          | `routes`, `routesAtStation`, `prediction`     |
| [route-map.mjs](./route-map.mjs)           | Node             | геометрия маршрута: bbox, длина нитки по Haversine, число точек                                                                                                                                           | `routes`                                      |
| [contracts.mjs](./contracts.mjs)           | Node + peer      | `infobus-kz/contracts`: строгий режим бросает `PreconditionViolationError` до запроса, мягкий ловит `PostconditionViolationError` и продолжает работу; плюс список `SPECS`                                  | — (нужен подставной `fetch`)                  |
| [workers.mjs](./workers.mjs)               | Cloudflare Workers | воркер отдаёт прогноз на остановку как JSON, кэш 10 секунд, ошибки API переводятся в HTTP-статусы                                                                                                        | `prediction`                                  |
| [deno.ts](./deno.ts)                       | Deno             | тот же клиент без Node-полифиллов, id города и остановки из аргументов                                                                                                                                     | `prediction`                                  |
| [cdn.html](./cdn.html)                     | браузер          | страница без сборки и зависимостей: модуль приходит с CDN, один вызов `routeAmount(6)`                                                                                                                    | `routeAmount`                                 |

`contracts.mjs` — единственный, кому мало `npm ci && npm run build`: ему нужен
установленный peer `@bejiihiu/design-contracts` (в репозитории он лежит в
`devDependencies`, в своём проекте его ставят отдельно).

## Node-скрипты

```bash
# быстрый старт
node examples/quickstart.mjs

# поиск остановки: запрос первым аргументом, город — опцией
node examples/station-search.mjs "мясокомбинат"
node examples/station-search.mjs "вокзал" --city 6
node examples/station-search.mjs                      # без запроса — первые 10 по алфавиту

# табло: город, остановка и период обновления меняются флагами
node examples/arrival-board.mjs
node examples/arrival-board.mjs --station 472 --city 6 --interval 5

# геометрия маршрута: --route — это busreportRouteId, не номер для человека
node examples/route-map.mjs
node examples/route-map.mjs --route 15 --city 6

# контракты: оба нарушения воспроизводятся без сети
node examples/contracts.mjs
```

У `station-search.mjs`, `arrival-board.mjs` и `route-map.mjs` есть `--help`:
это три скрипта с флагами. У `quickstart.mjs` и `contracts.mjs` флагов нет —
они показывают один сценарий целиком. Неизвестный флаг — код выхода 2, ошибка
API — код 1, штатное завершение (включая Ctrl+C на табло) — 0.

## Облачные рантаймы

[workers.mjs](./workers.mjs) и [deno.ts](./deno.ts) живут в облаке, а не в
терминале на вашей машине: это не скрипты «запустил и посмотрел», а куски
кода для платформ без `node:fs`, `Buffer` и `process`. Оба работают именно
потому, что пакет не тянет Node-встроенные модули: транспорт — стандартный
`fetch`, таймаут — `AbortController`.

Воркер собирает Wrangler из того же `package.json`, поэтому после публикации
в npm импорт в обоих файлах меняется на `import ... from 'infobus-kz'` — и
больше ничего:

```bash
# Deno 2: сеть только к infobus.kz, id города и остановки — аргументами
deno run --allow-net=infobus.kz examples/deno.ts
deno run --allow-net=infobus.kz examples/deno.ts 6 472
```

```toml
# wrangler.toml рядом с проектом воркера
name = "infobus-prediction"
main = "examples/workers.mjs"
compatibility_date = "2024-09-23"
```

`deno.ts` импортирует собранный `dist` по пути, потому что запускается до
публикации пакета; в своём проекте на Deno правильный импорт —
`npm:infobus-kz@^0.1.0`.

## Страница из CDN

[cdn.html](./cdn.html) — обратная сторона примеров: не скрипт, а страница,
которая грузит модуль как модуль (без сборки и без зависимостей) и делает один
вызов `routeAmount(6)`. Открывать её нужно по http: из `file://` браузер
модули не грузит.

```bash
npm ci && npm run build        # локальный source остаётся рабочим всегда
python -m http.server 8000     # или любой статический сервер, из корня репозитория
# http://localhost:8000/examples/cdn.html
```

Страница перебирает три источника и честно показывает, какой сработал: npm
через `esm.sh`, GitHub через `esm.sh` и локальную сборку. Основной — npm
(`https://esm.sh/infobus-kz@0.1.1`); esm.sh может отдавать 404 ещё несколько
минут после публикации новой версии. Запасной gh-адрес
(`https://esm.sh/gh/Unoffical-infobus/typescript-sdk`) не работает: `dist`
лежит в `.gitignore`, esm.sh не находит сборку. Если CDN молчит полностью,
всегда остаётся локальная сборка.

## Какие id используются

| Что                                         | Значение              | Откуда берётся      |
| ------------------------------------------- | --------------------- | ------------------- |
| Семей                                       | `cityId 6`            | `allCities()`       |
| Маршрут «1» («Мясокомбинат - ТЛЦ Северный») | `busreportRouteId 15` | `routes(6)`         |
| Остановка «Мясокомбинат (3)»                | `stationId 472`       | `stationCatalog(6)` |

Три ключа, на которых спотыкаются чаще всего:

- в путях маршрута нужен `busreportRouteId`, а не `id` и не `routeNumber`;
- `routeNumber` — строка (`"1"`, `"А-Ш"`), к числу не приводить;
- `stationId` уникален только внутри города: ключ — `{cityId}/{stationId}`.

## Данные живые

Все запросы, кроме `contracts.mjs`, уходят на настоящий `https://infobus.kz` и
стоят реального времени: числа на выходе меняются каждый запуск, а ночью борт
может быть не один. Пустой массив — штатный ответ, а не сбой:

- `busses` — пусто, когда на маршруте нет машин;
- `prediction` — пусто, когда движение завершено;
- `routesAtStation` — `null` значит «такой остановки нет», это не то же самое,
  что `[]`.

Сервис не требует авторизации. Скрипты делают по одному-два запроса и не
опрашивают API чаще, чем раз в 10 секунд: чужой сервер, очередь ему ни к чему.

## Когда что-то падает

Ошибки разбираются через `InfobusApiError`: `status` (0 — сеть или таймаут),
`detail` (причина от сервера), `url`. Каждый пример печатает их по-человечески
и выходит с кодом 1. Если упало не из-за сети — сначала `npm run build`:
в `dist` мог остаться старый клиент.

## Куда дальше

- [docs/recipes.md](../docs/recipes.md) — те же сценарии с разбором подводных
  камней: табло, карта маршрута, поиск остановки, путь с пересадками,
  локализация.
- [docs/endpoints.md](../docs/endpoints.md) — сигнатуры и реальные ответы всех
  методов клиента.
- [docs/contracts.md](../docs/contracts.md) — таблица инвариантов, цена
  проверок и режимы `strict`/`warn`/`audit`/`off`.
- [docs/errors.md](../docs/errors.md) — что отвечает сервер на каждый сбой и
  что из этого безопасно ретраить.
