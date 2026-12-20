# Типы данных

Модели ответов в том виде, в каком их отдаёт сервер: имена полей не
переименовываются, включая snake_case (`updated_at`, `num_stops`,
`directionForward`). Это осознанное решение — ответ сравнивается с
документацией API глазами, без таблицы соответствий; см.
[ARCHITECTURE.md](../ARCHITECTURE.md).

Все типы экспортируются из корня пакета (`import type { Route } from 'infobus-kz'`),
источник — `src/types/*`. Формат ошибок — отдельно в
[errors.md](./errors.md).

## Единицы измерения

Разнобой единиц — главная ловушка API. Сводка:

| Поле | Единица | Как переводить |
|---|---|---|
| `Prediction.prediction` | секунды | `formatPrediction(s)` → `"45 сек."` / `"2 мин."` |
| `Prediction.distance` | метры | — |
| `Prediction.avgSpeed`, `Prediction.speed` | км/ч | `-1` = неизвестна |
| `Prediction.generatedTime`, `Prediction.messageTime` | unix-**миллисекунды** | `new Date(ms)` |
| `Amounts.lastSyncAt` | unix-**секунды** | `formatLastSync(s)` → `Date` |
| `Bus.updated_at`, `Filling.updated_at` | ISO 8601 UTC | `new Date(str)` |
| `Route.schedule.interval` | минуты | `0` = не задан |
| `Bus.direction` | градусы 0–359 | `0` — север |
| `Filling.percentage` | проценты 0–100 | — |
| `Route.location`, `ClosedRoad.polyline` | пары `долгота широта` | `parseLocation` |

## География

### `Country` — `countries()`

| Поле | Тип | Описание |
|---|---|---|
| `id` | `number` | `KZ` = 1, `RU` = 2, `UA` = 3, `AA` = 4 (служебная «Организации»). |
| `code` | `string` | ISO-подобный код: `KZ`, `RU`, `UA`, `AA`. `AA` — не код ISO. |
| `name` | `string` | Название от вендора, не локализуется. |

### `City` — `cities(countryId)`

| Поле | Тип | Описание |
|---|---|---|
| `id` | `number` | Идентификатор города, он же `cityId` во всех городских путях. |
| `name` | `string` | Название от вендора. |
| `serviceURL` | `string` | Базовый хост городских путей; на 2026-12-20 у всех городов `https://infobus.kz`. |

### `CityDetail` — `allCities()`, `city(cityId)`

| Поле | Тип | Описание |
|---|---|---|
| `id` | `number` | Идентификатор города. |
| `name` | `string` | Название от вендора. |
| `lat` | `number` | Центр карты, широта. |
| `lon` | `number` | Центр карты, долгота. |
| `mapZoom` | `number` | Стартовый зум карты. |
| `mapLayers` | `string[]` | Имена слоёв: `osm`, `2gis`; список открытый, незнакомый слой просто не рисуйте. Первый элемент — слой по умолчанию. |
| `message` | `string` | Баннер: свободный текст вендора, часто двуязычный и с `\n`, часто пустой. Может содержать HTML. |
| `displayMessage` | `boolean` | Показывать ли баннер. |

## Маршруты

### `Route` — `routes(cityId)`

| Поле | Тип | Описание |
|---|---|---|
| `id` | `number` | Внутренний идентификатор записи. В подпутях не используется. |
| `cityId` | `number` | Повторяет запрошенный. |
| `busreportRouteId` | `number` | **Ключ маршрута** для `routeStations`, `busses`, `prediction` и статистики. |
| `routeName` | `string` | Название вида «Мясокомбинат - ТЛЦ Северный», без локализации. |
| `routeNumber` | `string` | Номер для человека. Строка: встречаются `А-Ш` и ведущие нули. |
| `location` | `string` | Нитка: пары `lng lat` через запятую, без WKT. Обе половины в одной строке. |
| `bussesOnRoute` | `number` | Сколько бортов на линии сейчас; `0` ночью — норма. |
| `schedule` | `Schedule \| null` | Расписание или `null`. Проверяйте и наличие ключа, и значение. |

### `Schedule` (`Route.schedule`)

| Поле | Тип | Описание |
|---|---|---|
| `busCount` | `number` | Плановое число машин на маршруте. |
| `interval` | `number` | Интервал движения в минутах; `0` — не задан. |
| `startStation` | `ScheduleEnd` | Конечная, от которой начинается движение. |
| `endStation` | `ScheduleEnd` | Конечная, на которой движение заканчивается. |

### `ScheduleEnd`

| Поле | Тип | Описание |
|---|---|---|
| `stationName` | `string` | Название конечной от вендора. |
| `firstTime` | `string` | Первый рейс `HH:MM`; пустая строка — время не задано. |
| `lastTime` | `string` | Последний рейс `HH:MM`; пустая строка — время не задано. |

## Остановки

### `Station` — `routeStations(cityId, routeId)`

| Поле | Тип | Описание |
|---|---|---|
| `id` | `number` | Идентификатор остановки внутри города. Один и тот же в обоих направлениях. |
| `routeId` | `number` | `busreportRouteId`, повторяет запрошенный. |
| `lat` | `number` | Широта — порядок обычный, в отличие от строки `location`. |
| `lon` | `number` | Долгота. |
| `name` | `string` | Название как есть, без локализации. |
| `sequenceNumber` | `number` | Сквозной номер объезда на всём кольце, не «номер в свою сторону». |
| `directionForward` | `boolean` | `true` — прямое направление, `false` — обратное. |

Одна физическая остановка встречается дважды: тот же `id`, другой
`sequenceNumber` — два направления кольца, обе записи нужны для отрисовки.

### `CityStation` — `stationCatalog(cityId)`

| Поле | Тип | Описание |
|---|---|---|
| `cityId` | `number` | Дублирует город из пути. |
| `id` | `number` | Уникален только внутри города. |
| `name` | `string` | Не нормализовано: бывают пробелы по краям и кавычки. `trim()` перед поиском. |
| `description` | `string` | Подпись: город, адрес или `Табло`. Часто пустая, логики на ней не строить. |
| `lat` | `number` | `0` — координаты не заданы. |
| `lon` | `number` | `0` — координаты не заданы. |

### `StationRouteId` — `routesAtStation(cityId, stationId)`

Псевдоним `number`. Сам ответ — `StationRouteId[] | null`: `null` означает,
что остановки или города нет, и это не то же самое, что `[]`.

## Телеметрия

### `Bus` — `busses(cityId, routeId)`

| Поле | Тип | Описание |
|---|---|---|
| `id` | `number` | Идентификатор борта (int64), бывает больше 2^32. Ключ маркера между опросами. |
| `cityId` | `number` | Идентификатор города. |
| `busreportRouteId` | `number` | Повторяет запрошенный. |
| `imei` | `string` | IMEI трекера. Пользователю не показывать. |
| `name` | `string` | Гаражный/госномер (`"112LF02"`, `"065AI18/M28P"`). |
| `direction` | `number` | Курс в градусах, 0–359; `0` — север. |
| `speed` | `number` | Скорость в км/ч; для м/с делите на 3,6. |
| `lat` | `number` | `0` вместе с `lon: 0` — битый GPS-фикс, борт отбрасывайте. |
| `lon` | `number` | Долгота. |
| `invalidAdapted` | `boolean` | Оборудован пандусом для маломобильных пассажиров. |
| `offline` | `boolean` | Не на связи или данные устарели — рисуется серым, без анимации. |
| `filling` | `Filling \| null` | Заполненность салона; чаще `null`. |
| `updated_at` | `string` | Время последнего сообщения борта, ISO UTC с микросекундами. Порог несвежести веб-клиента — 120 секунд. |

### `Filling` (`Bus.filling`)

| Поле | Тип | Описание |
|---|---|---|
| `capacity` | `number` | Номинальная вместимость салона, человек. |
| `filling` | `number` | Сколько человек в салоне по датчику. |
| `percentage` | `number` | Заполненность 0–100; её красит маркер на карте. |
| `updated_at` | `string` | Момент замера, ISO UTC до секунд. Не то же, что `Bus.updated_at`: салон может отставать на минуты. |

### `Amounts` — `busAmounts(cityId)`

| Поле | Тип | Описание |
|---|---|---|
| `lastSyncAt` | `number` | Последняя синхронизация телеметрии, unix-**секунды**. Не путать с `generatedTime` (мс) и `updated_at` (ISO). |
| `onRoute` | `number` | Бортов на линии. |
| `total` | `number` | Всего бортов; «вне маршрута» сервер не отдаёт — считайте `total - onRoute`. |

## Прогноз

### `Prediction` — `prediction(cityId, stationId)`

Ровно 11 полей:

| Поле | Тип | Описание |
|---|---|---|
| `routeId` | `number` | `busreportRouteId` маршрута. |
| `stationId` | `number` | Повторяет запрошенную. |
| `prediction` | `number` | Сколько ждать, **секунды**. Длительность, не метка времени. |
| `distance` | `number` | Расстояние, **метры**. Подпись, а не основа расчёта. |
| `avgSpeed` | `number` | Средняя скорость расчёта, **км/ч**. |
| `speed` | `number` | Текущая скорость, **км/ч**; `-1` — неизвестна. |
| `reverse` | `boolean` | `true` — обратное направление, `false` — прямое. |
| `mainPrediction` | `boolean` | «Основной» прогноз по маршруту; в живых ответах всегда `true`. |
| `generatedTime` | `number` | Момент генерации прогноза, unix-**миллисекунды**. |
| `messageTime` | `number` | Момент сообщения борта, unix-**миллисекунды**; в живых ответах равен `generatedTime`. |
| `busIMEI` | `string` | IMEI борта, по которому считали; ключ маркера на карте. |

На маршрут может приходиться несколько записей (по одной на борт), порядок
не гарантирован. Пустой массив при `200` — норма.

## Путь между точками

### `PathOption` — `findPath(cityId, from, to)`

Псевдоним `PathStep[]`: один вариант проезда — цепочка шагов. Длина цепочки
равна числу поездок (`1` — прямой маршрут). Пустой массив вариантов — путь
не проложен, это нормальный ответ.

### `PathStep` (элемент `PathOption`)

| Поле | Тип | Описание |
|---|---|---|
| `departure_stop` | `PathStop` | Остановка посадки. |
| `arrival_stop` | `PathStop` | Остановка высадки. |
| `route` | `{ id, name, number }` | `id` — `busreportRouteId`; `number` — строка (`"А-Ш"` бывает). |
| `num_stops` | `number` | Сколько остановок проехать на этом шаге. |

Пересадка — два соседних шага с разными `route.id`, где `arrival_stop`
предыдущего и `departure_stop` следующего совпадают по `id`.

### `PathStop`

| Поле | Тип | Описание |
|---|---|---|
| `id` | `number` | Идентификатор остановки внутри города. |
| `name` | `string` | Название как есть. |
| `location` | `{ lat, lng }` | Ключи именно `lat`/`lng` — не `lon`, как у остановок и бортов. |

## Статистика (`POST /statistic/add`)

### `RouteViewStat` — `sendRouteView(input)`

| Поле | Тип | Описание |
|---|---|---|
| `cid` | `number` | Идентификатор города. |
| `rid` | `number` | `busreportRouteId` маршрута, не `routeNumber`. |
| `rn` | `string` | Номер и название через дефис: `routeNumber + " - " + routeName`. |
| `t` | `'web'` | Источник события; других значений веб-клиент не шлёт. |

### `StationViewStat` — `sendStationView(input)`

| Поле | Тип | Описание |
|---|---|---|
| `cid` | `number` | Идентификатор города. |
| `sid` | `number` | Идентификатор остановки. |
| `sn` | `string` | Название остановки как есть, вместе с хвостами. |
| `t` | `'web'` | Источник события. |

## Перекрытия дорог (`@experimental`)

С 2026-10-12 оба эндпоинта отвечают `404`; формы ниже восстановлены по коду
веб-клиента — это контракт-гипотеза, а не наблюдение. См.
[endpoints.md](./endpoints.md#closedroadscityid).

### `Paginated<T>` — обёртка DRF-пагинации

| Поле | Тип | Описание |
|---|---|---|
| `results` | `T[]` | Записи текущей страницы. |
| `next` | `string \| null` | Абсолютный URL следующей страницы; `null` — конец. Пустой `results` при непустом `next` — не повод останавливаться. |

### `ClosedRoad` — элемент `Paginated<ClosedRoad>`

| Поле | Тип | Описание |
|---|---|---|
| `polyline` | `string` | Геометрия в формате `Route.location`: пары `lng lat` без WKT. |
| `description` | `string` | Краткое описание — тултип и заголовок попапа. |
| `reason` | `string` | Причина закрытия — тело попапа. |
| `display_text_on_map` | `boolean` | `true` — постоянный тултип на линии. |
| `starting_date` | `string \| null` | Дата начала закрытия. |
| `finish_date` | `string \| null` | Дата окончания; `null` — «до отмены». |
| `ttype` | `TransportType` (опционально) | Тип транспорта; может отсутствовать — тогда линия нейтрального стиля и вне легенды. |

### `TransportType` — элемент `Paginated<TransportType>`

| Поле | Тип | Описание |
|---|---|---|
| `name` | `string` | Название типа — строка легенды и попапа. |
| `line_color` | `string` | Цвет линии и образца в легенде. |
| `line_weight` | `number` | Толщина линии в пикселях. |

## Служебные типы

### `Lang` — `'ru' | 'kk' | 'en'`

Язык интерфейсных строк; на данные не влияет. Незнакомое значение в
конфиге — `TypeError` ещё в конструкторе клиента.

### `LocationPoint` — `{ lat: number; lng: number }`

Точка в привычном порядке: широта, долгота. Тот же порядок, что у
`lat`/`lng` в ответах `/stations` и `/busses`. Принимается `findPath`,
возвращается `parseLocation`.

### `TimetableUrlParams` — параметры `timetableUrl()`

| Поле | Тип | Описание |
|---|---|---|
| `serviceURL` | `string` (опционально) | Хост города; по умолчанию `https://infobus.kz`. |
| `cityId` | `number` | Идентификатор города. |
| `stationId` | `number` | Идентификатор остановки. |
| `directionForward` | `boolean` | Направление остановки. |
| `stationName` | `string` | Название для заголовка; кодируется автоматически, HTML-экранирования нет. |

## Утилиты

| Функция | Сигнатура | Что делает |
|---|---|---|
| `parseLocation` | `(location: string) => LocationPoint[]` | Разбирает строку `Route.location`. Строгая: пустая строка, не-пара, `NaN`, вне диапазона — `InfobusParseError`. |
| `formatLocation` | `(points: readonly LocationPoint[]) => string` | Собирает строку обратно; округление до пяти знаков, как у сервера. |
| `formatPrediction` | `(seconds: number) => string` | `"35 сек."` до минуты, дальше минуты с округлением вверх (`72` → `"2 мин."`). |
| `formatLastSync` | `(unixSeconds: number) => Date` | Секунды → `Date`. |
| `formatLastSyncIso` | `(unixSeconds: number) => string` | Секунды → строка UTC ISO 8601. |
| `parseProperties` | `(text: string) => Record<string, string>` | Разбор Java-properties: `\uXXXX`, `\t`/`\n`/`\r`/`\f`, продолжение строки, комментарии `#`/`!`. Битый `\uXX` не роняет разбор. |
| `getMessage` | `(messages, key, fallback?) => string` | Безопасное чтение бандла: промах → `fallback` или сам ключ. `Object.hasOwn`, так что `constructor`/`toString` не протекут. |

Числовой параметр у `formatPrediction`/`formatLastSync`/`formatLastSyncIso`
проверяется: отрицательное, `NaN` или `Infinity` — `InfobusParseError`.

## Что не экспортируется

Функции из `src/api/*` наружу не выносятся — их место за методами клиента
([ARCHITECTURE.md](../ARCHITECTURE.md)). `Paginated` и `TimetableUrlParams`
— экспортируются, они встречаются в публичных сигнатурах.
