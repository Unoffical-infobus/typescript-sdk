# Совместимость с рантаймами

Пакет — тонкая обёртка над HTTP API `infobus.kz`: ноль рантайм-зависимостей,
никакого `node:*`. Всё, что ему нужно от платформы, — стандартные `fetch`,
`AbortController`, `URL`, `URLSearchParams` и `setTimeout`. Поэтому один и тот
же `dist/index.js` работает в Node, Bun, Deno, Cloudflare Workers и браузере
без полифиллов.

На этой странице — что именно проверено, что ожидается по документации
рантаймов и чего пакет не делает вовсе.

## Матрица

| Рантайм                      | Версия         | Статус         | Чем подтверждено                                                                                                       |
| ---------------------------- | -------------- | -------------- | ---------------------------------------------------------------------------------------------------------------------- |
| Node.js                      | 24.2.0         | протестировано | ESM (`dist/index.js`) и CJS (`dist/index.cjs`): `routeAmount`, `prediction` — живые ответы                             |
| Node.js                      | 22.18+         | ожидается      | CI гоняет `typecheck`, `test`, `build` на матрице `22 / 24 / latest`; живой запрос на 22 локально не прогоняли         |
| Bun                          | 1.4.2          | протестировано | `bun` с импортом `dist/index.js`: `routeAmount`, `prediction` — живые ответы                                           |
| Deno                         | 2.9.9          | протестировано | [examples/deno.ts](../examples/deno.ts): `deno check` + `deno run` — живой ответ; `deno check` установленного тарболла |
| Cloudflare Workers (workerd) | `wrangler dev` | протестировано | [examples/workers.mjs](../examples/workers.mjs) в локальном `workerd`: `200` с прогнозом, `404`, `405`, ошибка API     |
| Браузер (Chromium)           | —              | протестировано | страница на `127.0.0.1`: два `GET`, `GET` текста и `POST` — `200`, preflight не потребовался                           |

«Протестировано» — значит запрос к живому API реально ушёл и вернулся с
данными. «Ожидается» — значит API есть в документации рантайма, но в этой
проверке мы не запускали.

Воспроизвести любую строку матрицы можно своими руками:

```bash
npm run build

node examples/quickstart.mjs                      # Node
bun examples/quickstart.mjs                       # Bun
deno run --allow-net=infobus.kz examples/deno.ts  # Deno

# Cloudflare Workers: main = "examples/workers.mjs" в wrangler.toml
wrangler dev   # и в соседнем терминале:
curl 'http://127.0.0.1:8787/?city=6&station=472'
```

Для браузера достаточно отдать `dist/index.js` любым статическим сервером и
импортировать его со страницы — так же, как это делают сборщики.

## Что пакет требует от платформы

| API                              | Где                               | Node 22.18+ | Node 24 | Bun | Deno | Workers | Браузер |
| -------------------------------- | --------------------------------- | ----------- | ------- | --- | ---- | ------- | ------- |
| `fetch`                          | `core.ts`, `defaultFetch()`       | да          | да      | да  | да   | да      | да      |
| `AbortController` + `setTimeout` | `core.ts`, `send()` — таймаут     | да          | да      | да  | да   | да      | да      |
| `URL`                            | `core.ts`, `normalizeBaseUrl()`   | да          | да      | да  | да   | да      | да      |
| `URLSearchParams`                | `core.ts`, `url()` и `postForm()` | да          | да      | да  | да   | да      | да      |
| `encodeURIComponent`             | `api/tools.ts`, `timetableUrl()`  | да          | да      | да  | да   | да      | да      |
| `JSON.parse`                     | `core.ts`, `get()`                | да          | да      | да  | да   | да      | да      |
| `Date`                           | `utils/time.ts`                   | да          | да      | да  | да   | да      | да      |

Чего в бандле нет — и почему это важно:

| Не используется                                | Чем заменено                                                                             |
| ---------------------------------------------- | ---------------------------------------------------------------------------------------- |
| `node:*`, `require`, `process`, `Buffer`, `fs` | ничем: файловой системы и окружения пакету не нужно                                      |
| `AbortSignal.timeout` / `AbortSignal.any`      | не понадобились: таймаут собран из `AbortController` и `setTimeout`                      |
| `structuredClone`                              | не нужен, ответ разбирается из строки                                                    |
| `TextEncoder` / `TextDecoder`                  | тело читается `response.text()`; `\uXXXX` из Java-properties разбирает `parseProperties` |
| `crypto`                                       | не нужен: сервис без авторизации и подписей                                              |

Проверить самому — ни одной строки, кроме импорта peer-пакета:

```bash
grep -RInE "node:|require\(|process\.|Buffer|new (TextEncoder|TextDecoder)|structuredClone" dist --include=*.js --include=*.cjs
```

На Windows без bash то же самое:

```powershell
Get-ChildItem dist -Recurse -Include *.js, *.cjs |
  Select-String -Pattern 'node:|require\(|process\.|Buffer|structuredClone'
```

Ожидаемый вывод — ровно одна строка: `var designContracts = require('@bejiihiu/design-contracts')`
в `dist/contracts/index.cjs`. Это импорт peer-пакета, а не встроенного модуля
Node, и живёт он только в отдельной точке входа `infobus-kz/contracts`.

## Рантаймы по одному

### Node.js

- Минимум — `22.18` (поле `engines`). Ниже npm выдаст предупреждение, а CI
  такой Node не проверяет. Версии `24.0`–`24.10` тоже вне `engines` у `tsup`,
  поэтому `npm install` ругнётся `EBADENGINE`: обновите patch-версию.
- ESM и CJS собираются оба: `import { InfobusClient } from 'infobus-kz'` и
  `const { InfobusClient } = require('infobus-kz')` ведут в разные файлы
  (`dist/index.js` / `dist/index.cjs`), поведение одинаковое.
- `fetch` берётся из `globalThis` в момент создания клиента. Если его нет или
  нужен свой агент, транспорт передаётся конфигом: `new InfobusClient({ fetch })`.
  Тип `FetchLike` для этого экспортируется.

### Bun

- Совместим с Node-версией API полностью, те же ESM/CJS-сборки. Ничего
  дополнительно настраивать не нужно.

### Deno

- Нужен `--allow-net` на домен API:
  `deno run --allow-net=infobus.kz script.ts`.
- Типы: для `import ... from 'npm:infobus-kz@^0.1.0'` Deno берёт `.d.ts` из
  `exports` пакета — проверено на установленном тарболле, `deno check` проходит.
  Если импортировать файл напрямую (`../dist/index.js`), типов не будет: Deno
  не подхватывает `.d.ts` рядом с обычным `.js`. В [примере](../examples/deno.ts)
  поэтому выписан маленький локальный тип.
- `Deno.exitCode` вместо `process.exitCode` — `process` в Deno без
  `node:process` не нужен, и пакет на него не опирается.

### Cloudflare Workers

- `export default { async fetch(request) { … } }`: клиент создаётся один раз на
  изолят, `fetch` и `AbortController` в workerd есть.
- Таймаут держите меньше бюджета запроса: `setTimeout` в Workers живёт только
  пока не завершился текущий запрос. Дефолтные 15 секунд — это уже много для
  воркера, в примере стоит `5_000`.
- Каждый вызов клиента — отдельный subrequest. На бесплатном плане их лимит
  небольшой, поэтому не опрашивайте API по каждому запросу к воркеру: кешируйте
  ответ (`cache-control: public, max-age=10` в примере).
- `dist/index.cjs` в Workers не нужен: берите ESM, Wrangler сам разберёт
  `exports`.

### Браузер

- CORS у API открыт: заголовок ответа `Access-Control-Allow-Origin: *`, методы
  `GET, POST, OPTIONS`. Отдельного прокси не требуется.
- Куки и заголовки авторизации не нужны: сервис публичный, а пакет ни того, ни
  другого не отправляет. Режим `credentials` в такой схеме не сработал бы, но он
  и не нужен.
- `POST /statistic/add` идёт с `application/x-www-form-urlencoded` — это
  safelisted `Content-Type`, поэтому preflight не нужен. Проверено по логу сети:
  между страницей и API нет ни одного `OPTIONS`.
- Ответ приходит с чужого домена, поэтому локальная разработка ведёт себя так
  же, как прод. Проверка шла со страницы на `http://127.0.0.1:8123`: три `GET`
  и один `POST` вернули `200` без ошибок в консоли.

## Чего не будет

- **Node < 22.18.** Пакет не обещает работу там: `engines` и CI начинаются с
  22.18. Код не использует ничего экзотичнее `fetch`, `AbortController` и
  `URLSearchParams`, но проверять и поддерживать старые версии мы не будем.
- **Авторизации.** Сервис публичный, токенов, ключей и заголовков авторизации в
  пакете нет. Появится закрытый эндпоинт — появится и способ его вызвать.
- **Стримов и инкрементального разбора.** Тело читается целиком
  `response.text()`, потом `JSON.parse`. Ответы API небольшие (кроме `/routes`,
  где в маршрутах лежит вся нитка), но ответ в сотни мегабайт съест память.
- **Пул соединений, прокси, `undici`-агентов, сертификатов и таймаутов на
  уровне сокета.** Один вызов — один запрос, своим транспортом пакет не
  управляет: нужен пул или агент — передайте `fetch` в конфиг, и пакет вызовет
  его как есть. Повторы и кэш в пакете есть, оба выключены по умолчанию:
  [retry.md](./retry.md), [cache.md](./cache.md).
- **Полифиллов.** Если в рантайме нет глобального `fetch`, конструктор кинет
  `TypeError` с просьбой передать `config.fetch`. Пакет ничего не подкладывает.

## Связанные страницы

- [README пакета](../README.md) — установка и `InfobusConfig`.
- [Рецепты](./recipes.md) — сценарии с полным кодом.
- [Ошибки](./errors.md) — что ретраить, а что нет: в разных рантаймах это
  особенно важно из-за лимитов на запросы.
