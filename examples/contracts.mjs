#!/usr/bin/env node
/* global console, Response */
/**
 * Runtime-контракты: строгий режим бросает, мягкий — сообщает и продолжает.
 *
 * `infobus-kz/contracts` — отдельный вход пакета поверх необязательного
 * peer-пакета `@bejiihiu/design-contracts`. Поэтому импортов два: ядро и
 * надстройка. Нужен собранный dist и установленный peer (он в devDependencies
 * репозитория):
 *
 *     npm ci
 *     npm run build
 *     node examples/contracts.mjs
 *
 * Сети пример не требует. Предусловие проверяется до запроса, поэтому первое
 * нарушение видно без сети; второе — постусловие — ловится на подставном
 * `fetch`, который отдаёт тело не той формы. Так демонстрация не зависит от
 * того, что сервер ответит в эту минуту.
 */
import { InfobusClient } from '../dist/index.js';
import { SPECS, withContracts } from '../dist/contracts/index.js';
import {
  PostconditionViolationError,
  PreconditionViolationError,
} from '@bejiihiu/design-contracts';

const CITY_ID = 6;
const STATION_ID = 472;

// 1. Строгий режим (по умолчанию). Отрицательный id — нарушение предусловия:
// исключение приходит синхронно, запроса нет вообще.
const strict = withContracts(new InfobusClient());

try {
  strict.prediction(-1, STATION_ID);
  console.log('строгий режим: нарушения не было — такого быть не должно');
} catch (error) {
  if (!(error instanceof PreconditionViolationError)) {
    throw error;
  }
  console.log(`строгий режим: ${error.message}`);
  console.log('  запроса не было: аргументы проверяются до сети');
}

// 2. Мягкий режим: то же нарушение уже не бросает, а уходит обработчику.
// Подставной транспорт отдаёт объект там, где `routeAmount` обещает число.
const violations = [];
const warn = withContracts(
  new InfobusClient({
    fetch: async () => new Response(JSON.stringify({ routes: 6 }), { status: 200 }),
  }),
  {
    mode: 'warn',
    only: ['routeAmount'],
    onViolation: (error) => violations.push(error),
  },
);

const amount = await warn.routeAmount(CITY_ID);
console.log(`мягкий режим: ответ всё равно вернулся, ${JSON.stringify(amount)}`);
console.log(`  нарушений записано: ${violations.length}`);

if (violations[0] instanceof PostconditionViolationError) {
  console.log(`  ${violations[0].message}`);
}

// 3. Список методов с инвариантами — чтобы узнать, что именно проверяется,
// исходники читать не нужно: `SPECS` экспортируется тем же входом.
console.log(`методов с контрактами: ${Object.keys(SPECS).length}`);
