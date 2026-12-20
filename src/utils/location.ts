import { InfobusParseError } from '../errors';

/**
 * Точка геометрии в привычном виде: сначала широта, потом долгота.
 *
 * Тот же порядок, что у `lat`/`lng` в ответах `/stations` и `/busses`, поэтому
 * точки маршрута можно складывать в один массив без перестановки полей.
 */
export interface LocationPoint {
  /** Широта, градусы. */
  lat: number;
  /** Долгота, градусы. */
  lng: number;
}

/** Обычная десятичная запись: `80.26137`, `-0.5`, `12`. Экспоненты и `0x` — уже не координаты. */
const DECIMAL = /^[+-]?(?:\d+(?:\.\d+)?|\.\d+)$/;

/** Знаков после запятой в {@link formatLocation}: у сервера их ровно пять. */
const COORDINATE_DIGITS = 5;

/**
 * Разбирает строку `location` из ответа `/cities/{cityId}/routes`.
 *
 * Формат — пары `долгота широта` через запятую, **без** префикса `LINESTRING`:
 *
 * ```text
 * "80.26137 50.36656, 80.25751 50.36961, 80.25752 50.36961"
 * ```
 *
 * Порядок координат обратный привычному `lat,lon` — внутри пары первой идёт
 * долгота. На выходе поля уже нормальные: `{ lat, lng }`.
 *
 * Разбор строгий: пустая строка, пара не из двух чисел, `NaN`, `Infinity`,
 * координата вне диапазона — всё это {@link InfobusParseError}. Молча
 * выбрасываются только пустые куски между задвоенными запятыми (`",,"`,
 * хвостовая запятая) — это не данные, а разделители.
 *
 * @param location строка из поля `location`, как пришла с сервера
 * @returns точки линии в порядке следования
 * @throws InfobusParseError если строка не разбирается
 *
 * @example
 * ```ts
 * parseLocation('80.26137 50.36656, 80.25751 50.36961');
 * // [{ lat: 50.36656, lng: 80.26137 }, { lat: 50.36961, lng: 80.25751 }]
 * ```
 */
export function parseLocation(location: string): LocationPoint[] {
  const points: LocationPoint[] = [];

  // переводы строк и табы отдельно не нормализуем: ниже и так режем по /\s+/
  for (const raw of location.split(',')) {
    const pair = raw.trim();
    if (pair === '') {
      continue;
    }

    const [lngText = '', latText = '', extra] = pair.split(/\s+/);
    if (latText === '' || extra !== undefined) {
      throw new InfobusParseError(
        `location: expected a "lng lat" pair, got ${JSON.stringify(pair)}`,
      );
    }

    const lng = parseCoordinate(lngText, 'longitude', pair);
    const lat = parseCoordinate(latText, 'latitude', pair);
    points.push({ lat, lng });
  }

  if (points.length === 0) {
    throw new InfobusParseError('location: no coordinate pairs found');
  }

  return points;
}

/**
 * Собирает строку `location` обратно — тот же формат, что отдаёт сервер.
 *
 * Координаты округляются до пяти знаков (у сервера их столько же), поэтому
 * `formatLocation(parseLocation(s))` даёт строку, эквивалентную исходной по
 * числам, но не побайтово: `80.3136` станет `80.31360`.
 *
 * @param points точки линии
 * @returns пары `долгота широта` через запятую с пробелом
 * @throws InfobusParseError если в точке не конечное число
 */
export function formatLocation(points: readonly LocationPoint[]): string {
  return points
    .map(({ lat, lng }) => `${formatCoordinate(lng)} ${formatCoordinate(lat)}`)
    .join(', ');
}

function parseCoordinate(text: string, name: 'longitude' | 'latitude', pair: string): number {
  if (!DECIMAL.test(text)) {
    throw new InfobusParseError(
      `location: ${name} in pair ${JSON.stringify(pair)} is not a decimal number`,
    );
  }

  const value = Number(text);
  const limit = name === 'longitude' ? 180 : 90;
  if (value < -limit || value > limit) {
    throw new InfobusParseError(
      `location: ${name} ${text} in pair ${JSON.stringify(pair)} is out of range [-${limit}, ${limit}]`,
    );
  }

  return value;
}

function formatCoordinate(value: number): string {
  if (!Number.isFinite(value)) {
    throw new InfobusParseError(`location: cannot format non-finite coordinate ${String(value)}`);
  }
  return value.toFixed(COORDINATE_DIGITS);
}
