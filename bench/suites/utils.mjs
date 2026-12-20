/**
 * Утилиты на реальных данных: нитка маршрута, форматирование прогноза и разбор
 * языкового бандла.
 *
 * Здесь нет ни клиента, ни транспорта — чистая работа с текстом, который
 * действительно приходит от сервиса.
 */

import { formatPrediction, parseLocation, parseProperties } from '../../dist/index.js';
import { fixture } from '../harness.mjs';

export const name = 'utils';
export const title = 'утилиты на живых данных';

/** `location` маршрута 15 (Алматы) — 529 точек, 10 КБ. */
const LOCATION_529 = fixture('route15-location.txt');

/** `GET /bundle/Messages_ru.properties` — 5.1 КБ Java-properties с `\uXXXX`. */
const MESSAGES_RU = fixture('Messages_ru.properties');

export function register(bench) {
  bench.add('parseLocation(529 точек)', () => parseLocation(LOCATION_529));
  bench.add('formatPrediction(125)', () => formatPrediction(125));
  bench.add('parseProperties(Messages_ru)', () => parseProperties(MESSAGES_RU));
}
