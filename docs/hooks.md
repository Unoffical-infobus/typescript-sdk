# Хуки запроса

Опциональная телеметрия: `hooks` в конфиге получают события жизненного цикла
запроса — отправку попытки, ответ, ошибку. По умолчанию хуков нет, и клиент не
зовёт ничего.

## Зачем

Обернуть клиент в логгер можно и снаружи, но снаружи видно только «вызов
начался» и «вызов упал». А внутри одного вызова происходит больше:

- ретрай делает несколько попыток, и снаружи это один запрос;
- попадание в кэш вообще не ходит в сеть — снаружи это неотличимо от быстрого
  ответа;
- таймаут, обрыв, не-2xx и битый JSON приходят снаружи одинаково — как отказ.

Хуки и есть ответ на «а что произошло на самом деле»: одно место, где видно
каждую попытку, её длительность, статус и то, был ли запрос вообще.

## Быстрый старт

```ts
import { InfobusClient } from 'infobus-kz';

const client = new InfobusClient({
  hooks: {
    onRequest: ({ method, url, attempt }) => {
      console.debug(`${method} ${url} (попытка ${attempt})`);
    },
    onResponse: ({ status, durationMs, cached }) => {
      console.debug(`${status} за ${durationMs} мс${cached ? ', из кэша' : ''}`);
    },
    onError: ({ url, error }) => {
      console.warn(`${url} упал`, error);
    },
  },
});
```

Ни один из трёх хуков не обязателен: можно задать только `onError` и получить
лог отказов, не трогая успешные запросы.

## События

Общий набор полей у всех трёх событий:

| Поле | Тип | Что значит |
|---|---|---|
| `method` | `string` | `GET` или `POST` |
| `url` | `string` | абсолютный URL запроса, с query |
| `attempt` | `number` | номер попытки, с единицы |

`onResponse` добавляет `status: number`, `durationMs: number` и
`cached: boolean`; `onError` добавляет `durationMs: number` и `error: unknown`.

### `onRequest`

Перед каждой попыткой, включая повторы политики. Одно событие — один поход в
сеть.

### `onResponse`

Ответ пришёл. И на `2xx`, и на `404`: для HTTP-ошибки это ответ, а не сбой
клиента, поэтому `onError` по ней не зовётся — статус смотрите здесь.

`durationMs` — время до заголовков. Тело к этому моменту ещё не читали и не
разбирали: `JSON.parse` может упасть уже после `onResponse`, и тогда придёт
`onError`.

### `onError`

Попытка падает, и вызывающему вот-вот полетит ошибка. `error` — ровно тот
объект, который вы получите в `catch`: `InfobusApiError` (таймаут, `status: 0`),
`InfobusError` (обрыв сети) или `InfobusParseError` (тело не прочиталось или не
разобралось).

## Что происходит на одном вызове

| Сценарий | События |
|---|---|
| `200` | `onRequest` → `onResponse` |
| `404` | `onRequest` → `onResponse` (`status: 404`), без `onError` |
| обрыв сети | `onRequest` → `onError` (`InfobusError`) |
| таймаут | `onRequest` → `onError` (`InfobusApiError`, `status: 0`) |
| битый JSON | `onRequest` → `onResponse` (`200`) → `onError` (`InfobusParseError`) |
| попадание в кэш | только `onResponse` с `cached: true` |
| `503`, потом `200` при `retry` | `onRequest(1)` → `onResponse(1)` → `onRequest(2)` → `onResponse(2)` |

Порядок внутри пары гарантирован; разных вызовов между собой — нет, они
переплетаются в порядке событий event loop.

## Попытки и повторы

`attempt` считает клиент, а не вы: первая попытка — `1`, каждый повтор
политики прибавляет единицу. Нумерация совпадает с той, что видит
`retry.shouldRetry(error, attempt)`, — в логах и в решениях о повторе одно и то
же число.

Неудачная попытка, которую политика решит повторить, всё равно даёт `onError`:
хук видит отказ каждой попытки, а не только финальный. Если нужно отличать
«попытка упала» от «вызов упал», сравните `attempt` с `retry.retries + 1` или
просто дождитесь промиса.

`POST /statistic/add` (`sendRouteView`, `sendStationView`) не повторяется
никогда, поэтому у него всегда `attempt: 1`.

## Кэш

Когда ответ пришёл из кэша клиента, `onRequest` не зовётся — в сеть никто не
ходил, — а `onResponse` приходит с `cached: true`, `durationMs: 0` и
`status: 200`. Статус `200` здесь не выдумка: в кэш попадают только успешные
ответы, ошибки не запоминаются. `url` — тот адрес, за которым кэш ходил в сеть
в прошлый раз.

Кэш выключен (по умолчанию) — событий с `cached: true` не бывает вовсе.

## Хуки не блокируют запрос

События синхронные: клиент зовёт хук и идёт дальше, ничего не ожидая.

- Исключение из хука глотается молча. Сломанный логгер не роняет запрос и не
  подменяет его ошибку: в `catch` вы получите исходную ошибку клиента, а не
  «logger is down».
- Асинхронный хук не ждут. Если он вернул промис, клиент его погасит, чтобы
  отказ не всплыл `unhandledRejection` и не убил процесс в Node, — но и
  результата не дождётся.
- Ничего не логируется и не печатается самим клиентом: молчание — часть
  контракта, иначе библиотека начала бы писать в чужой stdout.

Обратная сторона: время хука — это время запроса. Он выполняется на пути
вызова, поэтому внутри должна быть строка лога или инкремент метрики, а не
чтение файла.

## Пример: pino

```ts
import pino from 'pino';
import { InfobusClient } from 'infobus-kz';

const log = pino({ name: 'infobus' });

const client = new InfobusClient({
  retry: { retries: 2 },
  cache: { ttlMs: 60_000 },
  hooks: {
    onRequest: (info) => log.debug(info, 'request'),
    onResponse: (info) => log.debug(info, 'response'),
    // err первым полем pino разворачивает в стектрейс
    onError: ({ error, ...info }) => log.warn({ err: error, ...info }, 'request failed'),
  },
});
```

## Пример: OpenTelemetry

```ts
import { SpanStatusCode, trace } from '@opentelemetry/api';
import type { Span } from '@opentelemetry/api';
import { InfobusClient } from 'infobus-kz';

const tracer = trace.getTracer('infobus');
// идентификатора вызова клиент не выдаёт, поэтому пары клеим по url+attempt
const spans = new Map<string, Span>();

const client = new InfobusClient({
  hooks: {
    onRequest: ({ method, url, attempt }) => {
      const span = tracer.startSpan('infobus.request');
      span.setAttributes({ 'http.method': method, 'http.url': url, 'infobus.attempt': attempt });
      spans.set(`${url}#${attempt}`, span);
    },
    onResponse: ({ url, attempt, status, durationMs, cached }) => {
      const span = spans.get(`${url}#${attempt}`);
      if (span === undefined) return;
      span.setAttributes({
        'http.status_code': status,
        'infobus.duration_ms': durationMs,
        'infobus.cached': cached,
      });
      span.end();
      spans.delete(`${url}#${attempt}`);
    },
    onError: ({ url, attempt, error }) => {
      const span = spans.get(`${url}#${attempt}`);
      if (span === undefined) return;
      if (error instanceof Error) span.recordException(error);
      span.setStatus({ code: SpanStatusCode.ERROR, message: String(error) });
      span.end();
      spans.delete(`${url}#${attempt}`);
    },
  },
});
```

Честное ограничение: клиент не выдаёт идентификатор запроса, поэтому пары
событий приходится склеивать по `url` + `attempt`. Два одновременных одинаковых
вызова при этом неразличимы — реальные трейсы лучше строить на уровне
вызывающего кода, а хуки использовать для метрик и логов.

## Чего в хуках делать не надо

- **Бросать исключения в расчёте на них.** Они глотаются: ни запрос не
  отменится, ни ошибка не дойдёт.
- **Ждать асинхронную работу.** `async`-хук не остановит запрос; `await` внутри
  выполнится когда-нибудь потом, и результат уже никому не нужен.
- **Тяжелеть.** Сериализация ответов, синхронные файлы, `JSON.stringify` тела —
  всё это время вычитается из вашего же бюджета задержки. В хуках нет тела
  ответа, и это сделано намеренно.
- **Чинить данные.** Хуки ничего не возвращают и на запрос не влияют: подменить
  ответ, отменить попытку или подкрутить статус нельзя.
- **Считать `onResponse`/`onError` парой.** На не-2xx `onError` не зовётся;
  на битый JSON они приходят оба, но `onResponse` раньше.
- **Писать в хук `clearCache()` или другой вызов клиента.** Технически это
  сработает, но синхронный вызов клиента внутри хука — это событие внутри
  события: получите лишние записи и путаницу в порядке.

## Ограничения

- Нет идентификатора запроса и контекста трейса — только `method`, `url`,
  `attempt`.
- Нет тела ответа и заголовков: хуки для телеметрии, а не для перехвата данных.
- `durationMs` не включает чтение и разбор тела; полное время вызова считайте
  снаружи, вокруг `await`.
- Отменить запрос хуком нельзя: отмена — это `AbortSignal` у `retry`,
  см. [retry.md](./retry.md).
