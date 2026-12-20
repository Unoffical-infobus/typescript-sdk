# Рецепты

Пять готовых сценариев с полным кодом. Всё — на реальном API пакета, без
выдуманных методов. Примеры — обычные ES-модули с топ-левел `await`:
запускаются как есть (`node recipe.mjs`) на Node.js 22.18+ — том же минимуме,
что требует сам пакет (`engines.node`). В собранном пакете импорт такой:

```js
import { InfobusClient } from 'infobus-kz';
```

Внутри репозитория (скрипт лежит рядом с пакетом, пакет не установлен)
замените импорт на собранный `dist`:

```js
import { InfobusClient } from './dist/index.js';
```

Общие константы примеров: Семей — `cityId = 6`, маршрут `15`
(`routeNumber "1"`), остановка `472` («Мясокомбинат (3)»). Живые числа
меняются со временем — код от них не зависит.

## 1. Живое табло остановки

Прогноз прибытия с поллингом раз в 10 секунд — как у оригинального табло
(`setInterval(loadPredictionAndUpdateContent, 10000)` в веб-клиенте).
Номера маршрутов берутся из закэшированного `routes`: в ответе прогноза
есть только `routeId`.

```js
import { InfobusClient, formatPrediction } from 'infobus-kz';

const CITY_ID = 6;
const STATION_ID = 472;
const INTERVAL_MS = 10_000;

const client = new InfobusClient();

// Номера маршрутов — из тяжёлого списка, один раз на сессию.
// Ключ — busreportRouteId, не id и не routeNumber.
const routes = await client.routes(CITY_ID);
const numberByRouteId = new Map(routes.map(r => [r.busreportRouteId, r.routeNumber]));

async function tick() {
  const rows = await client.prediction(CITY_ID, STATION_ID);

  if (rows.length === 0) {
    console.log('Движение завершено (пустой ответ — норма, не ошибка)');
    return;
  }

  // Порядок записей сервер не гарантирует — сортируем по времени.
  rows.sort((a, b) => a.prediction - b.prediction);

  console.log(new Date().toLocaleTimeString());
  for (const row of rows) {
    const number = numberByRouteId.get(row.routeId) ?? `#${row.routeId}`;
    // speed: -1 — «неизвестна», не показываем как «-1 км/ч»
    const speed = row.speed < 0 ? '—' : `${row.speed} км/ч`;
    console.log(
      `  ${number.padEnd(5)} ${formatPrediction(row.prediction).padEnd(8)}` +
      `${row.distance} м, ${speed}`,
    );
  }
}

await tick();
const timer = setInterval(tick, INTERVAL_MS);

process.on('SIGINT', () => {
  clearInterval(timer); // опрос останавливается, когда табло закрыто
  process.exit(0);
});
```

Пример вывода:

```text
14:32:07
  1     2 мин.  385 м, 33 км/ч
  54    35 сек. 194 м, 0 км/ч
  102   3 мин.  879 м, —
```

Подводные камни:

- Пустой `[]` — штатный ответ (ночь, остановка вне движения): показывайте
  заглушку «Движение завершено», а не спиннер и не ретраи.
- `prediction` — секунды, `distance` — метры, скорости — км/ч; сводка
  единиц — в [types.md](./types.md#единицы-измерения).
- Одна строка на борт, на маршрут может быть несколько записей — табло
  оригинала показывает максимум две ближайшие на маршрут.

## 2. Карта маршрута

Нитка маршрута живёт в строке `Route.location`; парсер `parseLocation`
превращает её в точки `{ lat, lng }`. Строка содержит обе половины
(прямую и обратную) подряд — для ломаной это не мешает, точки идут по
линии.

```js
import { InfobusClient, parseLocation } from 'infobus-kz';

const CITY_ID = 6;
const ROUTE_NUMBER = '1'; // строка: бывают "А-Ш" и ведущие нули

const client = new InfobusClient();

const routes = await client.routes(CITY_ID);
const route = routes.find(r => r.routeNumber === ROUTE_NUMBER);
if (!route) {
  console.log(`Маршрут ${ROUTE_NUMBER} в городе ${CITY_ID} не найден`);
  process.exit(1);
}

const points = parseLocation(route.location);

// Для Leaflet: пары [lat, lng].
const leafletLine = points.map(p => [p.lat, p.lng]);
// Для Google/MapLibre в порядке GeoJSON: пары [lng, lat].
const geojsonLine = points.map(p => [p.lng, p.lat]);

console.log(`Маршрут ${route.routeNumber} — ${route.routeName}`);
console.log(`Точек в нитке: ${points.length}`);
console.log('Первые точки (lat, lng):', leafletLine.slice(0, 3));

// Дальше — ваша карта, например Leaflet:
// L.polyline(leafletLine).addTo(map);
```

Пример вывода:

```text
Маршрут 1 — Мясокомбинат - ТЛЦ Северный
Точек в нитке: 529
Первые точки (lat, lng): [[50.36656,80.26137],[50.36961,80.25751],[50.36961,80.25752]]
```

Подводные камни:

- Внутри пары первой идёт **долгота** (`"80.26137 50.36656"`), префикса
  `LINESTRING` нет. `parseLocation` возвращает уже нормальный
  `{ lat, lng }`.
- Разбор строгий: битая пара — `InfobusParseError` на весь вызов. Молча
  пропускаются только пустые куски между задвоенными запятыми.
- Делить нитку на направления по этой строке нельзя — обе половины лежат
  вместе без маркера границы. Направления есть только у остановок
  (`directionForward`).
- Нитка нужна для рисования линии; живое положение бортов — это `busses`,
  другой запрос.

## 3. Поиск остановки по названию

Серверного поиска нет: качаем каталог города один раз и фильтруем локально.
Названия не нормализованы, координаты бывают нулевыми.

```js
import { InfobusClient } from 'infobus-kz';

const CITY_ID = 6;
const QUERY = 'Мясокомбинат';

function normalize(text) {
  return text
    .toLowerCase()
    .replaceAll('ё', 'е')
    .replace(/[^\p{L}\p{N}]+/gu, ' ') // пробелы, кавычки, точки — в один пробел
    .trim();
}

const client = new InfobusClient();
const catalog = await client.stationCatalog(CITY_ID);

const results = catalog
  // нулевые координаты — «координат нет», для поиска по расстоянию они бесполезны
  .filter(s => s.lat !== 0 || s.lon !== 0)
  .filter(s => normalize(s.name).includes(normalize(QUERY)));

console.log(`Найдено ${results.length} из ${catalog.length} остановок`);
for (const station of results.slice(0, 10)) {
  console.log(`  [${station.id}] ${station.name} — ${station.lat}, ${station.lon}`);
}
```

Пример вывода:

```text
Найдено 5 из 932 остановок
  [457] Мясокомбинат(13) — 50.363499, 80.256693
  [472] Мясокомбинат (3) — 50.36657, 80.26139
  [814] Мясокомбинат — 50.364969, 80.254724
  [823] Мясокомбинат (13) — 50.363442, 80.256575
  [837] Мясокомбинат (3). — 50.36619, 80.26105
```

Подводные камни:

- Каталог — до тысяч записей и до сотен килобайт: запрашивайте один раз на
  сессию, не на каждый ввод в поисковую строку.
- `name` не нормализован: пробелы по краям, внутренние кавычки. `trim()` и
  приведение регистра — на вашей стороне; `normalize` выше — рабочий
  минимум, а не эталон.
- `id` уникален только внутри города: пары «город + остановка» — вместе.
- Дальше по остановке берите [`routesAtStation`](#routesatstationcityid-stationid)
  и [`prediction`](#predictioncityid-stationid) — рецепт 1.
- Каталог без нулевых координат не равен «все остановки на карте»: у части
  записей координат просто нет (в Ескельдинском районе 69 из 672).

## 4. Путь между точками

`findPath` проверяет координаты до сети (`NaN`/диапазон — `InfobusError`)
и возвращает варианты, не отсортированные по «лучшести». Пересадка — два
соседних шага с разными `route.id`.

```js
import { InfobusClient } from 'infobus-kz';

const CITY_ID = 6;
const from = { lat: 50.41237, lng: 80.23533 }; // «Университет.»
const to = { lat: 50.45352, lng: 80.26233 };   // «ЖК Асыл»

const client = new InfobusClient();
const options = await client.findPath(CITY_ID, from, to);

if (options.length === 0) {
  console.log('Путь не проложен — это нормальный ответ, а не ошибка');
  process.exit(0);
}

options.forEach((steps, i) => {
  console.log(`Вариант ${i + 1} (${steps.length === 1 ? 'без пересадок' : `${steps.length - 1} пересадка(и)`}):`);
  for (const step of steps) {
    console.log(
      `  №${step.route.number} «${step.route.name}»: ` +
      `${step.departure_stop.name} → ${step.arrival_stop.name}, ` +
      `${step.num_stops} ост.`,
    );
  }
});
```

Пример вывода:

```text
Вариант 1 (без пересадок):
  №1 «Мясокомбинат - ТЛЦ Северный»: Университет. → ЖК Асыл, 24 ост.
Вариант 2 (1 пересадка(и)):
  №10 «Туб. диспансер - 10-ый пер. Юности»: Университет → Международный автовокзал, 16 ост.
  №45 «ЖД Вокзал - Карагайлы»: Международный автовокзал → Пос. энергетик, 9 ост.
Вариант 3 (1 пересадка(и)):
  №1 «Мясокомбинат - ТЛЦ Северный»: Университет. → ТЛЦ Северный, 25 ост.
  №45 «ЖД Вокзал - Карагайлы»: ТЛЦ Северный → Пос. энергетик, 1 ост.
```

Подводные камни:

- Первый вариант в живом ответе — не лучший: сервер не сортирует. Хотите
  «меньше остановок» — сортируйте сами по сумме `num_stops`.
- Ключ координат — `lng` (в `PathStop.location`), не `lon`, как у остановок
  и бортов; точка отправления — тоже `{ lat, lng }`.
- `route.number` — строка.
- Пустой `[]` — «маршрут не найден», заглушка, не спиннер.

## 5. Локализация интерфейса

Данные сервер не локализует (названия стран, городов и остановок приходят
как есть) — переводятся только подписи интерфейса, и только через языковые
бандлы. `messagesParsed` скачивает и разбирает бандл, `getMessage` —
безопасное чтение.

```js
import { InfobusClient, getMessage } from 'infobus-kz';

const LANG = 'ru'; // 'ru' | 'kk' | 'en'

const client = new InfobusClient();
const messages = await client.messagesParsed(LANG);

// Подписи шапки из реального бандла:
console.log(getMessage(messages, 'Country'));  // 'Страна'
console.log(getMessage(messages, 'City'));     // 'Город'
console.log(getMessage(messages, 'Filling'));  // 'Заполненность'

// Промах не бросает исключение: вернёт fallback или сам ключ.
console.log(getMessage(messages, 'НетТакогоКлюча', '—')); // '—'

// Собственная строка с подстановкой на базе бандла:
const busAmount = 246;
console.log(
  getMessage(messages, 'BusAmountOut'), // 'Автобусов вне маршрута'
  busAmount,
);
```

Пример вывода:

```text
Страна
Город
Заполненность
—
Автобусов вне маршрута 246
```

Подводные камни:

- Набор ключей принадлежит вендору (сейчас 38, одинаков во всех языках) и
  меняется с его релизами — читайте только через `getMessage` с fallback.
- Ключей `constructor`/`toString` и прочих прототипных имён в бандле нет,
  но и подмена через них невозможна: `getMessage` проверяет
  `Object.hasOwn`.
- Русский и казахский бандлы приходят с `\uXXXX`-эскейпами; `messages`
  возвращает их как есть, `messagesParsed` — уже декодированные строки.
- Сырой текст бандла нужен редко; для UI берите `messagesParsed`.

## Проверка рецептов

Каждый рецепт выше запускался как Node-скрипт против собранного `dist`
пакета с живым API (2026-12-20, Семей). Если пример перестал запускаться
после обновления пакета — это баг, а не ваша ошибка: соберите
`npm run build` и сверьте сигнатуру с
[endpoints.md](./endpoints.md).
