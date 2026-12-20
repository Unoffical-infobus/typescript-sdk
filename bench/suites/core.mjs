/**
 * Транспортный слой без клиента: сборка URL и один `get` с разбором JSON.
 *
 * Это нижняя граница накладных расходов SDK — то, что добавляется к каждому
 * запросу до и после сети.
 */

import { HttpCore } from '../../dist/index.js';
import { fixture, mockTransport } from '../harness.mjs';

export const name = 'core';
export const title = 'HttpCore: URL и разбор ответа';

/** `GET /cities/6` — карточка города, 849 байт JSON. */
const CITY_6 = fixture('get-cities-6-lang-ru.json');

export function register(bench) {
  const core = new HttpCore({ fetch: mockTransport(CITY_6).fetch });

  bench.add('core.url() query (кириллица, boolean)', () =>
    core.url('/api/stations/search', {
      lang: 'ru',
      q: 'Абая',
      active: true,
      limit: 25,
    }),
  );

  bench.add('core.get /cities/6 (JSON.parse)', () => core.get('/cities/6', { lang: 'ru' }));
}
