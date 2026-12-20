import { InfobusParseError } from '../errors';

/** Сколько секунд в минуте. Ниже этого порога табло показывает секунды. */
const SECONDS_PER_MINUTE = 60;

/**
 * Форматирует `prediction` — время до прибытия в секундах — как на табло.
 *
 * Правило взято из веб-клиента (`js/timetable.js`) и менять его не нужно:
 * до минуты показываем секунды, дальше — минуты с округлением вверх, чтобы
 * «0 мин.» не появлялось.
 *
 * @param seconds время до прибытия в секундах, как в поле `prediction`
 * @returns `"45 сек."` или `"2 мин."`
 * @throws InfobusParseError если пришло отрицательное число, `NaN` или `Infinity`
 *
 * @example
 * ```ts
 * formatPrediction(35); // '35 сек.'
 * formatPrediction(60); // '1 мин.'
 * formatPrediction(72); // '2 мин.'
 * ```
 */
export function formatPrediction(seconds: number): string {
  // ceil сразу: 59.5 — это уже «1 мин.», а не «60 сек.»
  const total = Math.ceil(requireSeconds(seconds, 'prediction'));

  return total < SECONDS_PER_MINUTE
    ? `${total} сек.`
    : `${Math.ceil(total / SECONDS_PER_MINUTE)} мин.`;
}

/**
 * Переводит `lastSyncAt` из `busamounts` в `Date`.
 *
 * Поле приходит в unix-**секундах** (в отличие от `generatedTime` прогноза,
 * где миллисекунды), поэтому умножаем на тысячу.
 *
 * @param unixSeconds unix-время в секундах
 * @returns момент синхронизации
 * @throws InfobusParseError если пришло отрицательное число, `NaN` или `Infinity`
 */
export function formatLastSync(unixSeconds: number): Date {
  return new Date(requireSeconds(unixSeconds, 'lastSyncAt') * 1000);
}

/**
 * То же, что {@link formatLastSync}, но строкой UTC ISO 8601.
 *
 * @param unixSeconds unix-время в секундах
 * @returns например `"2026-12-20T11:25:51.000Z"`
 * @throws InfobusParseError если пришло отрицательное число, `NaN` или `Infinity`
 */
export function formatLastSyncIso(unixSeconds: number): string {
  return formatLastSync(unixSeconds).toISOString();
}

/**
 * Проверяет, что это правда секунды: конечное неотрицательное число.
 *
 * `-1` в поле `speed` — нормальный маркер «нет данных», но в `prediction` и
 * `lastSyncAt` отрицательное значение означает, что разбирать нечего.
 */
function requireSeconds(value: number, field: string): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) {
    throw new InfobusParseError(
      `${field} must be a non-negative number of seconds, got ${String(value)}`,
    );
  }
  return value;
}
