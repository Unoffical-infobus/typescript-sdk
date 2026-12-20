# Runtime-контракты

Design by Contract поверх клиента: те же методы, но с проверкой того, что на
вход подано, а на выходе пришло. Проверки живут в отдельной точке входа
`infobus-kz/contracts` и опираются на пакет
[`@bejiihiu/design-contracts`](https://github.com/bejiihiu/node-contracts)
(`>= 1.0.2`).

## Зачем

Клиент намеренно ничего не проверяет: что сервер ответил, то и вернулось, а
типы TypeScript на границе с сетью — обещание, а не гарантия. Контракты
добавляют то, чего типы сделать не могут:

- **Аргументы отсекаются до сети.** `prediction(-1, 472)` в строгом режиме
  падает исключением, запрос не уходит: в логах нет мусорного пути
  `/cities/-1/...`, в метриках — лишнего `4xx/5xx`.
- **Смена формы ответа видна сразу.** Вендор меняет поле или единицы
  измерения — постусловие валится на первом же вызове, а не через неделю в
  проде на `NaN` в интерфейсе.
- **Проверки можно включить в CI и выключить в проде** одним параметром, без
  правок кода вызовов.

Это опциональная надстройка, и это осознанно:

- Ядро пакета остаётся без рантайм-зависимостей. Корневой `infobus-kz` не
  импортирует ни контракты, ни peer-пакет.
- `@bejiihiu/design-contracts` — необязательный peer: не установлен — клиент
  работает как обычно, а `infobus-kz/contracts` падает на
  `ERR_MODULE_NOT_FOUND`.
- Каждый вызов обёрнутого метода стоит дороже обычного (см.
  [Ограничения](#ограничения)). Платить за это в горячем цикле опроса бортов
  нужно осознанно.

## Установка

```bash
npm i infobus-kz
npm i @bejiihiu/design-contracts   # нужен только для infobus-kz/contracts
```

Peer помечен как optional, поэтому сам по себе он не подтянется: ставится
отдельной командой, когда нужны контракты.

## Быстрый старт

```ts
import { InfobusClient } from 'infobus-kz';
import { withContracts } from 'infobus-kz/contracts';

const client = withContracts(new InfobusClient(), { mode: 'strict' });

// города и прогнозы — как обычно
const cities = await client.allCities();
const rows = await client.prediction(6, 472);

// предусловие: id должен быть целым положительным
client.prediction(-1, 472); // PreconditionViolationError, запрос не ушёл

// постусловие: сервер обязан вернуть массив строк прогноза
await client.prediction(6, 472); // PostconditionViolationError, если форма чужая
```

`withContracts` возвращает объект с тем же прототипом и полями, что у
исходного клиента:

```ts
const base = new InfobusClient();
const client = withContracts(base);

client instanceof InfobusClient; // true
client.core === base.core;       // true — транспорт тот же
base.prediction === client.prediction; // false — метод обёрнут
```

`core`, инжектированный `fetch`, конфиг и приватные помощники клиента остаются
рабочими: обёрнутый метод вызывает исходный с тем же `this`.

## Режимы

Режим задаётся в `withContracts` и **не** трогает глобальный конфиг
`@bejiihiu/design-contracts`: каждый вызов исполняется внутри `withConfig()`,
поэтому две обёртки в одном процессе живут с разными режимами.

| Режим | Предикаты | Нарушение | Когда использовать |
|---|---|---|---|
| `strict` (по умолчанию) | выполняются | бросает исключение | тесты, CI, локальная разработка |
| `warn` | выполняются | зовёт `onViolation`, вызов продолжается | постепенное включение на стейдже |
| `audit` | выполняются | `onViolation` (и `onAudit`, если настроен) без исключения | прод-телеметрия |
| `silent` | **не выполняются** | ничего | выключатель без затрат на предикаты |
| `off` | **не выполняются** | ничего | прод по умолчанию |

По умолчанию — `strict`, независимо от `NODE_ENV`: поведение не меняется между
dev и прод без явного решения. В проде ставьте `off`, `silent` или `warn`.

### warn: собрать нарушения, не падать

```ts
const client = withContracts(new InfobusClient(), {
  mode: 'warn',
  onViolation: (error) => {
    // error.kind — 'precondition' | 'postcondition' | ...
    // error.contractName — имя метода, error.conditionName — имя предиката
    logger.warn({ err: error.toJSON() }, 'infobus contract violation');
  },
});

const cities = await client.allCities(); // данные вернутся, даже если форма чужая
```

### audit: телеметрия без изменения поведения

```ts
const client = withContracts(new InfobusClient(), {
  mode: 'audit',
  onViolation: (error) => metrics.increment('infobus.contract', { name: error.contractName }),
});
```

`withContracts` умеет только `onViolation`. Записи аудита (`AuditRecord` с
`kind`, `durationMs`, `timestamp`) настраиваются глобально через `configure`
из `@bejiihiu/design-contracts`, адаптеры пакета — в его документации
([adapters.md](https://github.com/bejiihiu/node-contracts/blob/main/docs/adapters.md)).

### off: контракты выключены

```ts
const client = withContracts(new InfobusClient(), { mode: process.env.NODE_ENV === 'production' ? 'off' : 'strict' });
```

В `off` и `silent` предикаты не вызываются вообще — это не «посчитать и
проглотить», а честный пропуск проверок.

## Что проверяется

Таблица инвариантов — `SPECS` в `src/contracts/specs.ts`; её можно
импортировать (`import { SPECS } from 'infobus-kz/contracts'`) и посмотреть,
что именно проверяет метод.

| Метод | Предусловие | Постусловие |
|---|---|---|
| `countries(lang?)` | `lang` — `ru`/`kk`/`en`/`undefined` | массив |
| `cities(countryId, lang?)` | `countryId` — целое > 0, `lang` | массив |
| `allCities(lang?)` | `lang` | массив |
| `city(cityId, lang?)` | `cityId` — целое > 0, `lang` | объект |
| `routes(cityId, lang?)` | `cityId` — целое > 0, `lang` | массив |
| `routeStations(cityId, routeId, lang?)` | оба id, `lang` | массив |
| `stationCatalog(cityId, lang?)` | `cityId` — целое > 0, `lang` | массив |
| `routesAtStation(cityId, stationId)` | оба id | `null` или массив чисел |
| `busses(cityId, routeId)` | оба id | массив |
| `routeAmount(cityId)` | `cityId` — целое > 0 | целое `>= 0` |
| `busAmounts(cityId)` | `cityId` — целое > 0 | числа и `onRoute <= total` |
| `prediction(cityId, stationId)` | оба id | массив строк прогноза (11 полей, `generatedTime` в мс) |
| `findPath(cityId, from, to)` | id, обе точки в `[-90,90]`/`[-180,180]` | массив |
| `sendRouteView(input)` | `cid`/`rid` — id, `rn` — строка | `undefined` |
| `sendStationView(input)` | `cid`/`sid` — id, `sn` — строка | `undefined` |
| `messages(lang?)` | `lang` | строка |
| `messagesParsed(lang?)` | `lang` | объект |
| `timetableUrl(params)` | id, `directionForward` — boolean, `stationName` непустой | строка, начинающаяся с `http` |
| `closedRoads(cityId)` | `cityId` — целое > 0 | объект с массивом `results` |
| `transportTypes()` | — | объект с массивом `results` |

Строка прогноза проверяется по всем одиннадцати полям `Prediction`:
`routeId`, `stationId`, `prediction`, `distance`, `avgSpeed`, `speed`,
`messageTime` — числа; `generatedTime` — число больше `1.6e12` (2020-09-13,
unix-миллисекунды); `reverse` и `mainPrediction` — boolean; `busIMEI` — строка.
Лишние поля не мешают: проверяется наличие и типы документированных.

Предикаты терпимы к легальным особенностям API: `[]` — валидный ответ списка,
`null` у `routesAtStation` — валидный ответ, `speed: -1` — валидная скорость,
`routeAmount: 0` для неизвестного города — валидный ответ.

## Фильтр методов

Обернуть не всё, а часть — полезно, когда горячий цикл хочется оставить как
есть:

```ts
// только там, где данные входят в приложение
const client = withContracts(base, { only: ['prediction', 'busses'] });

// всё, кроме опроса телеметрии
const client2 = withContracts(base, { skip: ['busses', 'prediction'] });
```

`skip` сильнее `only`. Неизвестное имя (опечатка) — `TypeError`, а не тихий
пропуск.

## Ограничения

- **Стоимость вызова.** Обёрнутый метод медленнее обычного: предикаты
  выполняются на каждом вызове, плюс разрешение конфига и `AsyncLocalStorage`.
  Порядок величин для этой библиотеки — несколько микросекунд на вызов
  (замеры в
  [benchmarks.md](https://github.com/bejiihiu/node-contracts/blob/main/docs/benchmarks.md)).
  Для UI-запросов это шум, для поллинга в тесном цикле — заметно.
- **Предусловие бросает синхронно.** Библиотека проверяет аргументы до вызова
  метода, поэтому `client.prediction(-1, 472)` в `strict` — это `throw`, а не
  отклонённый промис. `await` ловит и то, и другое; `.catch()` на вызове без
  `await` — нет.
- **Постусловие — это отказ промиса.** Метод уже сходил в сеть: контракт ловит
  не «плохой запрос», а «неожиданный ответ».
- **Контракт — гипотеза о форме.** Если вендор расширит ответ, `strict` начнёт
  падать на данных, которые раньше проходили. Именно для этого есть `warn`,
  `audit` и `off`.
- **Не замена валидации ввода.** Контракты проверяют аргументы методов, а не
  содержимое пользовательского ввода, который вы кладёте в `sendStationView`
  или `timetableUrl`; экранирование и политика показа — по-прежнему на
  вызывающем (см. [types.md](./types.md) и [errors.md](./errors.md)).
- **Типы не меняются.** `withContracts` возвращает `InfobusClient`: тот же
  публичный API, никаких новых методов и никакой информации о нарушении в
  типах результата.
- **Копия, а не тот же объект.** `withContracts` создаёт объект с тем же
  прототипом и полями; ссылочного равенства `client === wrapped` нет.
  Сравнивайте по `core` или по поведению.

## Ссылки

- Пакет контрактов: [bejiihiu/node-contracts](https://github.com/bejiihiu/node-contracts)
- API: [docs/api.md](https://github.com/bejiihiu/node-contracts/blob/main/docs/api.md)
- Режимы: [docs/modes.md](https://github.com/bejiihiu/node-contracts/blob/main/docs/modes.md)
- Ошибки: [docs/errors.md](https://github.com/bejiihiu/node-contracts/blob/main/docs/errors.md)
