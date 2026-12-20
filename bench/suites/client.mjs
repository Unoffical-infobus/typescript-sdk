/**
 * Клиент целиком: `InfobusClient` → `src/api/*` → `HttpCore` → `JSON.parse`.
 *
 * Транспорт подменён мок-функцией, которая отдаёт тело, снятое с живого API,
 * поэтому здесь меряется всё, кроме сети: сборка URL, таймаут-обвязка,
 * разбор ответа и (во второй паре) работа кэша.
 */

import { InfobusClient } from '../../dist/index.js';
import { fixture, mockTransport } from '../harness.mjs';

export const name = 'client';
export const title = 'клиент с мок-транспортом';

/** `GET /cities/6/routeamount` — голое число `45`. */
const ROUTE_AMOUNT = fixture('get-cities-6-routeamount.json');

/** `GET /cities` — 18 городов, 9.4 КБ JSON. */
const ALL_CITIES = fixture('get-cities-lang-ru.json');

export function register(bench) {
  const live = new InfobusClient({ fetch: mockTransport(ROUTE_AMOUNT).fetch });
  bench.add('client.routeAmount(6)', () => live.routeAmount(6));

  const cold = new InfobusClient({ fetch: mockTransport(ALL_CITIES).fetch });
  bench.add('client.allCities() no-cache', () => cold.allCities());

  // кэш-хит: ответ уже лежит внутри клиента, транспорт дёргаться не должен
  const transport = mockTransport(ALL_CITIES);
  const warm = new InfobusClient({
    fetch: transport.fetch,
    cache: { ttlMs: 60_000 },
  });
  let fetchesAfterWarmup = 0;

  bench.add('client.allCities() cache-hit', () => warm.allCities(), {
    beforeAll: async () => {
      await warm.allCities();
      fetchesAfterWarmup = transport.calls.count;
    },
    afterAll: () => {
      if (transport.calls.count !== fetchesAfterWarmup) {
        throw new Error('cache-hit ушёл в транспорт: кэш не работает, цифра врёт');
      }
    },
  });
}
