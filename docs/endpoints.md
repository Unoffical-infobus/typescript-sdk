# Эндпоинты

Справочник методов `InfobusClient`. Один раздел = один метод: сигнатура,
HTTP-путь, параметры, возвращаемый тип, пример и реальный (сокращённый, но
честный) ответ. Серверные снимки сделаны живыми запросами 2026-12-20 на
Семее (`cityId = 6`, маршрут `15`, остановка `472`); полные дословные тела —
в коллекции вербатим репозитория документации API.

Общие правила, действующие на все методы:

- **Язык.** Явный аргумент `lang` важнее `config.lang` из конструктора.
  Сервер принимает `?lang=`, но на JSON-ответы он не влияет — локализуются
  только языковые бандлы ([messages](#messageslang-string),
  [messagesParsed](#messagesparsedlang-record-string-string)).
- **Кэша в клиенте нет.** Что сервер ответил, то и вернулось. Тяжёлые и
  редко меняющиеся списки (`allCities`, `stationCatalog`, `routes`) берите
  один раз на сессию сами.
- **Ошибки не заворачиваются:** `InfobusApiError` на не-2xx, `InfobusError`
  на сеть и таймаут, `InfobusParseError` на битый JSON. Подробности и
  таблица «что приходит» — в [errors.md](./errors.md).
- **Завершающий слеш** на сервере — редирект `301`; клиент ходит только по
  каноническим путям без слеша, так что на практике он не встречается.

Содержание:

| Метод | Путь |
|---|---|
| [`countries`](#countrieslang-lang) | `GET /api/countries` |
| [`cities`](#citiescountryid-lang) | `GET /api/countries/{countryId}/cities` |
| [`allCities`](#allcitieslang-lang) | `GET /cities` |
| [`city`](#citycityid-lang) | `GET /cities/{cityId}` |
| [`routes`](#routescityid-lang) | `GET /cities/{cityId}/routes` |
| [`routeStations`](#routestationscityid-routeid-lang) | `GET /cities/{cityId}/routes/{routeId}/stations` |
| [`stationCatalog`](#stationcatalogcityid-lang) | `GET /cities/{cityId}/stations` |
| [`routesAtStation`](#routesatstationcityid-stationid) | `GET /cities/{cityId}/stations/{stationId}/routesatstation` |
| [`busses`](#bussescityid-routeid) | `GET /cities/{cityId}/routes/{routeId}/busses` |
| [`routeAmount`](#routeamountcityid) | `GET /cities/{cityId}/routeamount` |
| [`busAmounts`](#busamountscityid) | `GET /cities/{cityId}/busamounts` |
| [`prediction`](#predictioncityid-stationid) | `GET /cities/{cityId}/stations/{stationId}/prediction` |
| [`findPath`](#findpathcityid-from-to) | `GET /cities/{cityId}/pathsbwpoints` |
| [`sendRouteView`](#sendrouteviewinput) | `POST /statistic/add` |
| [`sendStationView`](#sendstationviewinput) | `POST /statistic/add` |
| [`messages`](#messageslang-string) | `GET /bundle/Messages_{lang}.properties` |
| [`messagesParsed`](#messagesparsedlang-record-string-string) | `GET /bundle/Messages_{lang}.properties` |
| [`closedRoads`](#closedroadscityid) | `GET /closedroads/cr/api/v1/roads/` |
| [`transportTypes`](#transporttypes) | `GET /closedroads/cr/api/v1/transport-types/` |
| [`timetableUrl`](#timetableurlparams) | (сборка URL, без сети) |

---

## `countries(lang?: Lang): Promise<Country[]>`

Страны сервиса — `GET /api/countries`. Четыре записи, пагинации нет:
Казахстан (`1`), Россия (`2`), Україна (`3`) и служебная запись
`4`/`AA` «Организации» — это не страна, в селекторе её обычно скрывают.

```ts
const countries = await client.countries();
```

```json
[
  {"id":1,"code":"KZ","name":"Казахстан"},
  {"id":2,"code":"RU","name":"Россия"},
  {"id":3,"code":"UA","name":"Україна"},
  {"id":4,"code":"AA","name":"Организации"}
]
```

Подводные камни:

- Названия приходят на языке вендора и не локализуются: Украина всегда
  «Україна». Переводов интерфейса — только [бандлы](#messageslang-string).
- Ошибки на любом `lang` нет — параметр игнорируется.

## `cities(countryId: number, lang?: Lang): Promise<City[]>`

Города страны — `GET /api/countries/{countryId}/cities`.

```ts
const kz = await client.cities(1); // 13 городов
```

```json
[
  {"id":1,"name":"Астана","serviceURL":"https://infobus.kz"},
  {"id":55,"name":"Абайская область","serviceURL":"https://infobus.kz"},
  {"id":16,"name":"Актау","serviceURL":"https://infobus.kz"}
  // … всего 13 записей для countryId=1
]
```

Подводные камни:

- Неизвестная страна отвечает пустым массивом, а не `404`.
- Порядок не гарантирован — сортируйте на клиенте.
- Если нужны сразу все города, дешевле [`allCities`](#allcitieslang-lang):
  один запрос вместо четырёх.

## `allCities(lang?: Lang): Promise<CityDetail[]>`

Все города сервиса одним запросом — `GET /cities`. 18 записей, ~9 КБ;
список меняется редко — берите один раз на сессию.

```ts
const cities = await client.allCities();
```

```json
[
  {"id":50,"name":"Bus Service KRG","lat":49.8064,"lon":73.0855,"mapZoom":12,"mapLayers":["2gis","osm"],"message":"","displayMessage":false}
  // … всего 18 записей
]
```

Подводные камни:

- Форма записи совпадает с [`city`](#citycityid-lang), но поля `serviceURL`
  здесь нет.
- `message` — баннер города, может содержать HTML: вставляйте как разметку,
  без исполнения скриптов.

## `city(cityId: number, lang?: Lang): Promise<CityDetail>`

Детали города — `GET /cities/{cityId}`. Всё для инициализации карты: центр,
`mapZoom`, слои, баннер.

```ts
const city = await client.city(6);
```

```json
{"id":6,"name":"Семей","lat":50.4166,"lon":80.2562,"mapZoom":13,"mapLayers":["2gis","osm"],"message":"…двуязычный баннер, часто пустой…","displayMessage":false}
```

Подводные камни:

- Несуществующий город — честный `404` с телом `{}` (в отличие от
  подресурсов, которые отвечают `[]`/`0`).
- Показ баннера: только при `displayMessage === true` и непустом `message`.
  Баннер не кэшируйте — `displayMessage` меняется от запроса к запросу.
- Координаты — стартовая позиция карты, не границы города.

## `routes(cityId: number, lang?: Lang): Promise<Route[]>`

Маршруты города — `GET /cities/{cityId}/routes`. Самый тяжёлый ответ API:
в каждой записи лежит вся нитка `location`. Объёмы живого API: Семей —
365 КБ, Астана — 616 КБ. Берите один раз и держите в памяти.

```ts
const routes = await client.routes(6);
const first = routes[0];
console.log(first.routeNumber, first.routeName); // "1" "Мясокомбинат - ТЛЦ Северный"
```

Реальный ответ (у организации «Сейнур, ТОО», `cityId = 53`, один маршрут;
нитка сокращена):

```json
[{"id":55960692,"cityId":53,"busreportRouteId":142,"routeName":"развозка","routeNumber":"1","location":"69.35852 53.27702, 69.35835 53.27810, … 69.35852 53.27702","bussesOnRoute":0,"schedule":null}]
```

Заполненное расписание того же формата (`busreportRouteId: 15`, Семей):

```json
{"busCount":8,"endStation":{"firstTime":"07:00","lastTime":"20:04","stationName":"ТЛЦ Северный"},"interval":17,"startStation":{"firstTime":"07:00","lastTime":"20:04","stationName":"Мясокомбинат (3)"}}
```

Подводные камни:

- Ключ маршрута во всех подпутях — `busreportRouteId`, **не** `id`: поле
  `id` внутреннее и в путях не встречается.
- `routeNumber` — строка (`"1"`, `"А-Ш"`, бывают ведущие нули); к числу не
  приводить.
- `location` — пары `долгота широта` через запятую, **без** префикса
  `LINESTRING`. Порядок обратный привычному: сначала долгота. Обе половины
  (прямая и обратная) лежат в одной строке, точки иногда дублируются.
  Разбирайте через `parseLocation` — см. [рецепт про карту](./recipes.md#2-карта-маршрута).
- Несуществующий город отвечает `[]`, не `404`.

## `routeStations(cityId: number, routeId: number, lang?: Lang): Promise<Station[]>`

Остановки маршрута — `GET /cities/{cityId}/routes/{routeId}/stations`.
Прямое и обратное направления склеены в один массив: у маршрута 15 Семея —
68 записей, `sequenceNumber` 1–36 прямое, 37–68 обратное.

```ts
const stops = await client.routeStations(6, 15);
const forward = stops.filter(s => s.directionForward);
```

Первая, граничная и последняя записи реального ответа:

```json
{"id":472,"routeId":15,"lat":50.36657,"lon":80.26139,"name":"Мясокомбинат (3)","sequenceNumber":1,"directionForward":true}
{"id":1185,"routeId":15,"lat":50.45202,"lon":80.25707,"name":"ТЛЦ Северный","sequenceNumber":36,"directionForward":true}
{"id":472,"routeId":15,"lat":50.36657,"lon":80.26139,"name":"Мясокомбинат (3)","sequenceNumber":68,"directionForward":false}
```

Подводные камни:

- Делите по `directionForward`, а не пополам — половины бывают разной длины.
- Одна остановка встречается дважды с тем же `id`, но разным
  `sequenceNumber` — это два направления кольца, а не дубли.
- Список статичен в течение дня — кэшируйте по `{cityId}/{routeId}`.
- `routeId` здесь — `busreportRouteId` маршрута, а не `routeNumber`.
- Несуществующий маршрут отвечает `[]`.

## `stationCatalog(cityId: number, lang?: Lang): Promise<CityStation[]>`

Каталог остановок города — `GET /cities/{cityId}/stations`. От сотен до
тысяч записей (Семей — 932, Аягоз — 2016); серверного поиска нет — качайте
один раз и фильтруйте локально.

```ts
const catalog = await client.stationCatalog(6);
const named = catalog.filter(s => s.lat !== 0 && s.lon !== 0);
```

Реальные записи (город 54, Ескельдинский район — там видны оба случая):

```json
{"cityId":54,"id":227,"name":"Аптека","description":"Талдыкорган","lat":0,"lon":0}
{"cityId":54,"id":232,"name":"Рахат","description":"","lat":45.017237,"lon":78.375092}
{"cityId":54,"id":479,"name":"Фиалка","description":"Табло","lat":45.01987,"lon":78.37685}
```

Подводные камни:

- `lat`/`lon` бывают `0`/`0` — координат нет, а не точка в океане. В
  каталоге Ескельдинского района таких 69 из 672. Отбрасывайте до
  отрисовки и до поиска «ближайшей остановки».
- `id` уникален только внутри города — ключ кэша `{cityId}/{stationId}`.
- `name` не нормализован (пробелы по краям, кавычки) — `trim()` перед
  поиском. Рабочий пример — [рецепт поиска](./recipes.md#3-поиск-остановки-по-названию).
- `description` — подпись для человека (город, адрес, `Табло`), часто
  пустая; логики на ней не строить.

## `routesAtStation(cityId: number, stationId: number): Promise<StationRouteId[] | null>`

Маршруты через остановку —
`GET /cities/{cityId}/stations/{stationId}/routesatstation`.

```ts
const routeIds = await client.routesAtStation(6, 472);
if (Array.isArray(routeIds)) {
  console.log(routeIds); // [15, 54, 60, 99, 102, 105, 109, 127]
}
```

Подводные камни:

- Возвращается плоский массив `busreportRouteId`; номера и названия берите
  из закэшированного [`routes`](#routescityid-lang).
- Для несуществующей остановки или города сервер отдаёт `null` — и это не
  то же самое, что `[]` (остановка есть, маршрутов нет). Проверяйте
  `Array.isArray()` перед итерацией.
- Направления не различаются, порядок не гарантирован.
- `lang` эндпоинт не принимает — в ответе нет ни одной строки.

## `busses(cityId: number, routeId: number): Promise<Bus[]>`

Борта на маршруте — `GET /cities/{cityId}/routes/{routeId}/busses`.
Единственный эндпоинт живого трекинга; веб-клиент опрашивает его раз в
5 секунд, стороннему клиенту хватает 10–15.

```ts
const busses = await client.busses(6, 15);
for (const bus of busses) {
  if (bus.lat === 0 && bus.lon === 0) continue; // нет GPS-фикса
  console.log(bus.name, bus.lat, bus.lon, bus.speed);
}
```

Первая запись реального ответа (маршрут 15, Семей) и борт с датчиком
заполненности (Кокшетау):

```json
{"id":5812045671,"cityId":6,"busreportRouteId":15,"imei":"863151075648987","name":"112LF02","direction":97,"speed":0,"lat":50.43481,"lon":80.3136,"invalidAdapted":false,"offline":true,"filling":null,"updated_at":"2026-12-20T11:25:51.991476Z"}
```

```json
{"id":5812273452,"cityId":13,"busreportRouteId":1,"imei":"867157048423255","name":"76","direction":72,"speed":4,"lat":53.28807,"lon":69.418548,"invalidAdapted":true,"offline":false,"filling":{"capacity":70,"filling":9,"percentage":12,"updated_at":"2026-12-20T11:48:49Z"},"updated_at":"2026-12-20T11:50:24.125558Z"}
```

Подводные камни:

- `lat: 0` вместе с `lon: 0` — отсутствие GPS-фикса, а не точка на карте.
- `filling` чаще `null` (нет датчика или молчит) — код должен жить без него.
- `offline: false` при `speed: 0` — норма (борт в пробке). Несвежесть
  считайте по `updated_at` (UTC): порог веб-клиента — 120 секунд.
- Пустой массив — норма (ночь, город без телеметрии, несуществующий
  маршрут — различить нельзя).
- Связывайте маркеры по `id`, а не по `name`/`imei`.
- `lang` не принимает.

## `routeAmount(cityId: number): Promise<number>`

Количество маршрутов города — `GET /cities/{cityId}/routeamount`. Тело —
голое число, не объект.

```ts
const amount = await client.routeAmount(6); // 45
```

Подводные камни:

- Неизвестный город отвечает `0` — это не ошибка.
- Запрос избыточен, если [`routes`](#routescityid-lang) уже загружен: там
  та же длина массива.
- `lang` не принимает.

## `busAmounts(cityId: number): Promise<Amounts>`

Счётчики бортов города — `GET /cities/{cityId}/busamounts`.

```ts
import { formatLastSync } from 'infobus-kz';

const { onRoute, total, lastSyncAt } = await client.busAmounts(6);
// onRoute=230, total=246, вне линии = total - onRoute = 16
console.log(formatLastSyncIso(lastSyncAt)); // 2026-12-20T11:25:51.000Z
```

```json
{"lastSyncAt":1797765951,"onRoute":230,"total":246}
```

Подводные камни:

- `lastSyncAt` — unix-**секунды**. Передача в `new Date()` напрямую даст
  1970 год; переводите через `formatLastSync`/`formatLastSyncIso`.
- Бортов «вне маршрута» сервер не отдаёт — считайте `total - onRoute`.
- `onRoute: 0, total: 0` при непустом списке маршрутов — норма: у города не
  настроена телеметрия (так отвечает Астана и все организации из `AA`).
- `lang` не принимает.

## `prediction(cityId: number, stationId: number): Promise<Prediction[]>`

Прогноз прибытия на остановку —
`GET /cities/{cityId}/stations/{stationId}/prediction`. Основной источник
для табло; по строке на борт, идущий к остановке.

```ts
const rows = await client.prediction(6, 472);
rows.sort((a, b) => a.prediction - b.prediction);
for (const row of rows) {
  console.log(row.routeId, formatPrediction(row.prediction)); // 15 "2 мин."
}
```

Две из четырёх записей реального ответа (остановка 472 «Мясокомбинат (3)»):

```json
[{"avgSpeed":19,"busIMEI":"860103065306699","distance":385,"generatedTime":1797767368000,"mainPrediction":true,"messageTime":1797767368000,"prediction":72,"reverse":true,"routeId":15,"speed":33,"stationId":472},
 {"avgSpeed":24,"busIMEI":"863591023118908","distance":879,"generatedTime":1797767407000,"mainPrediction":true,"messageTime":1797767407000,"prediction":149,"reverse":true,"routeId":102,"speed":-1,"stationId":472}]
```

Подводные камни:

- Единицы: `prediction` — секунды до прибытия (длительность, не метка
  времени), `distance` — метры, `avgSpeed`/`speed` — км/ч, `generatedTime`/
  `messageTime` — unix-миллисекунды.
- `speed: -1` — скорость неизвестна: не показывайте «-1 км/ч» и не считайте
  борт стоящим.
- Порядок записей не гарантирован — сортируйте по `prediction`.
- `[]` при `200` — норма (ночь, несуществующая остановка): это заглушка
  «движение завершено», а не спиннер.
- Число строк меняется от запроса к запросу — не считайте его константой.
- Поллинг табло — раз в 10 секунд, пока окно открыто; см.
  [рецепт табло](./recipes.md#1-живое-табло-остановки).
- `lang` не принимает.

## `findPath(cityId: number, from: LocationPoint, to: LocationPoint): Promise<PathOption[]>`

Варианты проезда между точками — `GET /cities/{cityId}/pathsbwpoints`.

```ts
import type { LocationPoint } from 'infobus-kz';

const from: LocationPoint = { lat: 50.41237, lng: 80.23533 }; // «Университет.»
const to: LocationPoint = { lat: 50.45352, lng: 80.26233 };   // «ЖК Асыл»
const options = await client.findPath(6, from, to);
```

Реальный ответ — три варианта (первый и один с пересадкой; имена сокращены):

```json
[
  [{"departure_stop":{"id":816,"name":"Университет.","location":{"lat":50.41237,"lng":80.23533}},"arrival_stop":{"id":1375,"name":"ЖК Асыл","location":{"lat":50.45352,"lng":80.26233}},"route":{"id":15,"name":"Мясокомбинат - ТЛЦ Северный","number":"1"},"num_stops":24}],
  [
    {"departure_stop":{"id":448,"name":"Университет","location":{"lat":50.41246,"lng":80.23552}},"arrival_stop":{"id":779,"name":"Международный автовокзал","location":{"lat":50.44686,"lng":80.27481}},"route":{"id":128,"name":"…","number":"10"},"num_stops":16},
    {"departure_stop":{"id":779,"name":"Международный автовокзал","location":{"lat":50.44686,"lng":80.27481}},"arrival_stop":{"id":468,"name":"Пос. энергетик","location":{"lat":50.45014,"lng":80.26304}},"route":{"id":125,"name":"…","number":"45"},"num_stops":9}
  ]
]
```

Подводные камни:

- Имена query-параметров на сервере строгие: `sourceLat`, `sourceLng`,
  `targetLat`, `targetLng` — именно `lng`, а не `lon`. В SDK координаты
  проверяются до сети: `NaN` или выход за диапазон — `InfobusError`, запрос
  не уходит.
- Пустой массив — «путь не проложен», а не ошибка.
- Варианты не отсортированы по «лучшести»: в реальном ответе первым идёт
  вариант с 24 остановками, а не с одной пересадкой.
- Длина цепочки шагов = число поездок: `1` — прямой маршрут, больше —
  с пересадками.
- `lang` не принимает.

## `sendRouteView(input: RouteViewStat): Promise<void>`

Событие «открыли карточку маршрута» — `POST /statistic/add`,
`application/x-www-form-urlencoded`.

```ts
client.sendRouteView({ cid: 6, rid: 15, rn: '1 - Мясокомбинат - ТЛЦ Северный', t: 'web' });
```

Тело запроса — форма `cid=6&rid=15&rn=…&t=web`; ответ — `{}` и ни на что
не влияет.

Подводные камни:

- Fire-and-forget: вызывайте без `await` в обработчике UI и не ретрайте.
- `t` игнорируется и всегда уходит как `web`.
- Кривой `cid`/`rid` отсекается до сети (`InfobusError`) — форма с `NaN`
  не отправится.

## `sendStationView(input: StationViewStat): Promise<void>`

Событие «кликнули по остановке» — тот же `POST /statistic/add`, поля
`cid`/`sid`/`sn`.

```ts
client.sendStationView({ cid: 6, sid: 472, sn: 'Мясокомбинат (3)', t: 'web' });
```

Подводные камни — те же, что у [`sendRouteView`](#sendrouteviewinput);
`sn` передавайте как есть, вместе с хвостами в имени.

## `messages(lang?: Lang): Promise<string>`

Сырой языковой бандл — `GET /bundle/Messages_{lang}.properties`. Доступны
`ru` (5110 байт, 38 ключей), `kk` (4824), `en` (1324); другой суффикс —
`404`.

```ts
const raw = await client.messages('ru');
// 'ArrivalPoint = \\u041F\\u0443\\u043D\\u043A\\u0442 \\u043D\\u0430\\u0437\\u043D\\u0430\\u0447\\u0435\\u043D\\u0438\\u044F'
```

Подводные камни:

- Тело приходит как `application/octet-stream` с Java-properties внутри:
  в `ru`/`kk` не-ASCII закодирован эскейпами `\uXXXX`. Гнать его через
  JSON-парсер нельзя — поэтому метод возвращает текст как есть.
- Кэш-бастер `?_=` не добавляется: сервер его игнорирует.
- Готовый разбор — [`messagesParsed`](#messagesparsedlang-record-string-string).

## `messagesParsed(lang?: Lang): Promise<Record<string, string>>`

Разобранный языковой бандл — тот же файл плюс `parseProperties`.

```ts
import { getMessage } from 'infobus-kz';

const messages = await client.messagesParsed('ru');
getMessage(messages, 'Route');      // 'Маршрут'
getMessage(messages, 'НетТакого');  // 'НетТакого' — сам ключ как fallback
```

Подводные камни:

- Набор ключей принадлежит вендору и меняется с его релизами, поэтому тип —
  `Record<string, string>`; безопасное чтение — только `getMessage`.
- Один бандл = 38 ключей, состав одинаков во всех языках; гарантии на это
  нет — `getMessage` с fallback покрывает промахи.

## `closedRoads(cityId: number): Promise<Paginated<ClosedRoad>>`

Закрытые участки дорог города — `GET /closedroads/cr/api/v1/roads/`
(query: `format=json`, `city={cityId}`).

```ts
const page = await client.closedRoads(6);
console.log(page.results, page.next);
```

Подводные камни:

- **Эндпоинт недоступен с 2026-10-12**: сервер отвечает `404` с HTML от
  nginx на все пути, включая корень. Проверено повторно 2026-12-20.
  Вызов сейчас завершится `InfobusApiError` со статусом `404`, HTML в
  `body` — см. [errors.md](./errors.md).
- Форма ответа — гипотеза, восстановленная по коду веб-клиента, а не
  наблюдение. Пагинация DRF: идите по абсолютному `next`, пока он не станет
  `null`; пустой `results` при непустом `next` — не повод останавливаться.
- Загружайте сначала [`transportTypes`](#transporttypes): `ttype` записи
  ссылается на эти типы.

## `transportTypes(): Promise<Paginated<TransportType>>`

Справочник видов транспорта для легенды —
`GET /closedroads/cr/api/v1/transport-types/`.

```ts
const types = await client.transportTypes();
```

Подводные камни:

- Тот же статус, что у [`closedRoads`](#closedroadscityid): `404` от nginx
  с 2026-10-12, форма — гипотеза по коду веб-клиента.
- Без справочника линии дорог рисовать можно, легенды не будет.

## `timetableUrl(params: TimetableUrlParams): string`

Ссылка на HTML-табло остановки — сборка `{serviceURL}/timetable/?…` без
сети. `serviceURL` по умолчанию `https://infobus.kz`.

```ts
const url = client.timetableUrl({
  cityId: 6,
  stationId: 472,
  directionForward: true,
  stationName: 'Мясокомбинат (3)',
});
// https://infobus.kz/timetable/?serviceURL=https://infobus.kz&cid=6&sid=472&sdf=true&sn=%D0%9C%D1%8F%D1%81%D0%BE%D0%BA%D0%BE%D0%BC%D0%B1%D0%B8%D0%BD%D0%B0%D1%82%20(3)
```

Подводные камни:

- Это URL страницы, а не JSON: таблицу рисует браузер, дёргая
  [`routesAtStation`](#routesatstationcityid-stationid) и
  [`prediction`](#predictioncityid-stationid). Для программы берите эти два
  эндпоинта напрямую; ссылка нужна как кнопка «открыть оригинал».
- `serviceURL` уходит дважды — в хост страницы и в query: скрипт табло
  читает хост именно из query.
- `stationName` кодируется автоматически, но HTML-экранирования нет —
  передавайте только имена из API, не пользовательский ввод.
- Подписи таблицы на странице захардкожены по-русски, `lang` у неё нет.
