# Документация SDK

Справочник по пакету `infobus-kz` — типизированному клиенту публичного API
infobus.kz (онлайн-мониторинг общественного транспорта Казахстана).

## С чего начать

1. [README пакета](../README.md) — установка, минимальный пример, настройка
   `InfobusConfig`.
2. [Рецепты](./recipes.md) — пять готовых сценариев с полным кодом: табло
   остановки, карта маршрута, поиск остановки, путь между точками,
   локализация интерфейса.
3. [Эндпоинты](./endpoints.md) — все 19 страниц API: сигнатура, путь,
   параметры, пример кода и реальный ответ, подводные камни.
4. [Типы](./types.md) — модели данных: таблицы полей, единицы измерения,
   nullability.
5. [Ошибки](./errors.md) — классы ошибок, что отдаёт сервер на каждый сбой,
   что безопасно ретраить.
6. [Контракты](./contracts.md) — опциональная надстройка Design by Contract:
   установка peer-пакета, режимы `strict`/`warn`/`audit`, какие инварианты
   проверяются и чего они не делают.
7. [Кэш](./cache.md) — опциональный TTL-кэш справочных ответов: что кэшируется,
   что нет и почему, настройки, риски устаревания.
8. [Публикация](./publishing.md) — как выпустить релиз: версия и CHANGELOG,
   тег, что делает workflow, какие нужны секреты, проверка в npm и откат.
8. [Зависимости](./dependencies.md) — как обновляется пакет: Dependabot,
   что уезжает в `main` само, что ждёт человека, почему `typescript`
   заморожен.
9. [Дрейф спецификации](./drift.md) — сверка путей SDK с OpenAPI-спекой:
   запуск `scripts/drift-check.mjs`, коды выхода, как читать таблицу и что
   делать при каждом статусе расхождения.
10. [Совместимость](./compat.md) — матрица рантаймов: Node 22/24, Bun, Deno,
    Cloudflare Workers, браузер. Что проверено живьём, какие API нужны
    платформе и чего пакет не умеет вовсе.

## Как читать

- [endpoints.md](./endpoints.md) отвечает на вопрос «как вызвать и что
  придёт». У каждого метода есть раздел «Подводные камни» — его стоит
  прочитать до первого продового бага, а не после.
- [types.md](./types.md) — справочник полей. Имена полей совпадают с
  серверными (snake_case там, где сервер его использует) — это осознанное
  решение, см. [ARCHITECTURE.md](../ARCHITECTURE.md).
- [errors.md](./errors.md) отвечает на вопрос «что делать, когда упало».
  Сервер отвечает нестандартно: подресурсы несуществующих id отдают `200`
  с `[]`/`null`/`0`, а нечисловые id — то `400`, то `500` в зависимости от
  эндпоинта. Без этой таблицы легко написать ретрай, который не нужен.
- [recipes.md](./recipes.md) — копируемые сценарии. Каждый рецепт опирается
  только на реальный API пакета; «полезных» выдуманных методов в примерах нет.
- [contracts.md](./contracts.md) — Design by Contract: зачем, как включить,
  режимы и ограничения. Читать, если хотите, чтобы чужая форма ответа падала
  на границе, а не в интерфейсе.
- [cache.md](./cache.md) — кэш справочников: включается одним полем конфига,
  по умолчанию выключен. Читать, если приложение дёргает `routes` или
  `stationCatalog` чаще, чем раз в десять минут.

## Краткая карта пакета

| Область | Методы клиента | Страница |
|---|---|---|
| География | `countries`, `cities`, `allCities`, `city` | [endpoints.md](./endpoints.md) |
| Маршруты и остановки | `routes`, `routeStations`, `stationCatalog`, `routesAtStation` | [endpoints.md](./endpoints.md) |
| Телеметрия | `busses`, `routeAmount`, `busAmounts` | [endpoints.md](./endpoints.md) |
| Прогноз и путь | `prediction`, `findPath` | [endpoints.md](./endpoints.md), [recipes.md](./recipes.md) |
| Статистика | `sendRouteView`, `sendStationView` | [endpoints.md](./endpoints.md), [errors.md](./errors.md) |
| Локализация | `messages`, `messagesParsed` | [endpoints.md](./endpoints.md), [recipes.md](./recipes.md) |
| Табло и карта перекрытий | `timetableUrl`, `closedRoads`, `transportTypes` | [endpoints.md](./endpoints.md) |
| Утилиты | `parseLocation`, `formatLocation`, `formatPrediction`, `formatLastSync`, `formatLastSyncIso`, `parseProperties`, `getMessage` | [types.md](./types.md), [recipes.md](./recipes.md) |

Внутреннее устройство слоёв — `core` → `api` → `client` — описано в
[ARCHITECTURE.md](../ARCHITECTURE.md); для использования пакета оно не нужно.

## Проверки

Типы публичного API стерегутся компиляционными тестами: `npm run test:types` прогоняет `vitest --typecheck` по `tests/types.test-d.ts`.
