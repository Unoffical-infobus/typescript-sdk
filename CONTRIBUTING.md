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
5. **Методы клиента** дописывает интеграционный агент: `src/client.ts`
   переэкспортирует ваши функции, сам модуль его не импортирует.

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

## Перед коммитом

```bash
npm run typecheck && npm test && npm run build
```

Коммиты — Conventional Commits, subject ≤50 символов, один коммит = одно
логическое изменение. `git push` делает мейнтейнер.

## Владение файлами

`package.json`, `tsconfig.json`, `tsup.config.ts`, `vitest.config.ts`,
`eslint.config.js`, `src/core.ts`, `src/errors.ts`, `src/client.ts`,
`src/index.ts`, `src/types/index.ts`, `tests/helpers/mockFetch.ts` — фундамент.
Менять их в рамках доменной задачи не нужно: если чего-то не хватает, это
повод для отдельного коммита в фундамент, а не для правки «по пути».
