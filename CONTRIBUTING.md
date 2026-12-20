# Как добавить модуль эндпоинта

Клиент собран из маленьких модулей: `src/core.ts` знает про fetch и ошибки,
домены — только про свой кусок API. Никаких зависимостей от клиента:
в модуль приходит `HttpCore`.

## Шаги

1. **Типы** — `src/types/<area>.ts`. Имена полей копируйте у сервера
   (`busreportRouteId`, `updated_at`), camelCase не вводим. Nullability — по
   фактам: сервер отдаёт `null`, значит `T | null`.
2. **Функции** — `src/api/<area>.ts`. Сигнатура одна и та же:

   ```ts
   export function getRouteAmount(core: HttpCore, cityId: number): Promise<number> {
     return core.get<number>(`/cities/${cityId}/routeamount`);
   }
   ```

   Первый аргумент — `core`, дальше параметры пути, `lang?: Lang` — если
   эндпоинт его принимает (сервер его игнорирует, но контракт клиента соблюдаем).
   POST — `core.postForm(path, { cid, rid, rn, t: 'web' })`.
3. **Ре-экспорт типов** — добавьте `export type * from './<area>';` в
   `src/types/index.ts`. Файл общий: правьте только свою строку.
4. **Тесты** — `tests/<area>.test.ts` на `vitest`, транспорт из
   `tests/helpers/mockFetch.ts` (`captureFetch`, `jsonResponse`, `textResponse`).
   В юнит-тестах сети нет вообще. Ассерты — на URL, query, поля и ошибки.
5. **Метод клиента** — `src/client.ts`: один метод на эндпоинт, JSDoc и ровно
   один вызов функции домена в теле. Зависимость идёт в одну сторону: фасад
   импортирует модуль домена, модуль про фасад не знает.

## Правила

- Строгий TS: `npm run typecheck` обязан быть чистым, `noUncheckedIndexedAccess` включён.
- JSDoc — на всём публичном, по-человечески и без сленга. Внутри кода
  комментарии живые, можно с `)` — но только там, где правда неочевидна.
- Экспорт наружу — через `src/index.ts`; `@internal` в документацию не тащим.
- Не выдумывать поля и пути: источник истины — `docs/20-reference` и
  `openapi/infobus.openapi.yaml` в репозитории документации, плюс живые ответы.
- Живой тест — `tests/live.test.ts`, включается переменной `INFOBUS_LIVE=1`
  (в PowerShell: `$env:INFOBUS_LIVE='1'; npx vitest run tests/live.test.ts`).
  Только проверки формы, без ассертов на меняющиеся числа.

## Тулчейн

- **Node.js ≥ 22.18** — это же значение в `engines.node` и в README. CI собирает
  матрицей `22 / 24 / latest`: две поддерживаемые LTS плюс последний стабильный
  релиз, чтобы поломка от нового Node всплывала до пользователей.
- **TypeScript 6.0.3**, хотя актуальна 7.x. Ограничивают соседи:
  `typescript-eslint@8` требует `typescript >=4.8.4 <6.1.0`, а `typedoc@0.28` —
  `5.x || 6.0.x`. Пока оба не поддержат 7, потолок — 6.0.x. Поэтому обновление
  `typescript` выше этой ветки — ручное решение вместе с апгрейдом этих двух
  пакетов, а не автоматический PR от Dependabot.
- **tsup 9** больше не подставляет `baseUrl` в dts-пайплайн, поэтому костыля
  `ignoreDeprecations` в `tsconfig.json` нет. Сам tsup требует
  `^22.18.0 || ^24.11.0 || >=26`, так что на Node 24.0–24.10 `npm install`
  поругается `EBADENGINE` — обновите patch-версию Node.
- Остальное — по последнему мажору: `vitest 5`, `eslint 10` (flat config,
  `eslint.config.js`), `prettier 3`, `typedoc 0.28`.

## Перед коммитом

```bash
npm run typecheck && npm test && npm run build
```

Коммиты — Conventional Commits, subject ≤50 символов, один коммит = одно
логическое изменение. `git push` делает мейнтейнер.

## Что меняется вместе

Добавление эндпоинта — это один набор файлов: `src/types/<area>.ts`, строка
ре-экспорта в `src/types/index.ts`, `src/api/<area>.ts`, метод в
`src/client.ts`, `tests/<area>.test.ts` и строка в таблице эндпоинтов
[ARCHITECTURE.md](./ARCHITECTURE.md). Если что-то из списка забыть, это видно
сразу: тип не экспортируется, метод не вызывается, путь не попадает в
`scripts/drift-check.mjs`.

Общие файлы — `package.json`, `tsconfig.json`, `tsup.config.ts`,
`vitest.config.ts`, `eslint.config.js`, `src/core.ts`, `src/errors.ts` — меняйте
отдельным коммитом и с объяснением зачем: на них стоят все домены, и правка
«по пути» задевает чужие эндпоинты.
