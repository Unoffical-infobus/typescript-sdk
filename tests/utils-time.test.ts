import { describe, expect, it } from 'vitest';

import { InfobusParseError } from '../src/errors';
import { formatLastSync, formatLastSyncIso, formatPrediction } from '../src/utils/time';

/**
 * Значения `prediction` из вербатима (`get-cities-6-stations-472-prediction.json`
 * и `get-cities-16-stations-1158-prediction.json`): 26, 35, 72, 149 и 896 секунд.
 */
describe('formatPrediction', () => {
  const cases: ReadonlyArray<readonly [seconds: number, expected: string]> = [
    [0, '0 сек.'],
    [1, '1 сек.'],
    [26, '26 сек.'],
    [35, '35 сек.'],
    [45, '45 сек.'],
    [59, '59 сек.'],
    [60, '1 мин.'],
    [61, '2 мин.'],
    [72, '2 мин.'],
    [119, '2 мин.'],
    [120, '2 мин.'],
    [149, '3 мин.'],
    [896, '15 мин.'],
  ];

  for (const [seconds, expected] of cases) {
    it(`${seconds} сек. → «${expected}»`, () => {
      expect(formatPrediction(seconds)).toBe(expected);
    });
  }

  it('на границе 60 секунд уже минуты, а не «60 сек.»', () => {
    expect(formatPrediction(59)).toBe('59 сек.');
    expect(formatPrediction(59.5)).toBe('1 мин.');
    expect(formatPrediction(60)).toBe('1 мин.');
  });

  it('не показывает «0 мин.» на дробных секундах', () => {
    expect(formatPrediction(0.4)).toBe('1 сек.');
    expect(formatPrediction(0.0001)).toBe('1 сек.');
  });

  const broken: ReadonlyArray<readonly [name: string, value: number]> = [
    ['отрицательное', -1],
    ['NaN', Number.NaN],
    ['Infinity', Number.POSITIVE_INFINITY],
    ['-Infinity', Number.NEGATIVE_INFINITY],
  ];

  for (const [name, value] of broken) {
    it(`кидает InfobusParseError: ${name}`, () => {
      expect(() => formatPrediction(value)).toThrow(InfobusParseError);
      expect(() => formatPrediction(value)).toThrow('prediction must be a non-negative');
    });
  }
});

describe('formatLastSync', () => {
  /** `{"lastSyncAt":1797765951,...}` — вербатим `get-cities-6-busamounts.json`. */
  const LAST_SYNC_AT = 1_797_765_951;

  it('трактует lastSyncAt как секунды, а не миллисекунды', () => {
    const date = formatLastSync(LAST_SYNC_AT);

    expect(date).toBeInstanceOf(Date);
    expect(date.getTime()).toBe(1_797_765_951_000);
    expect(date.toISOString()).toBe('2026-12-20T11:25:51.000Z');
  });

  it('formatLastSyncIso отдаёт UTC ISO 8601', () => {
    expect(formatLastSyncIso(LAST_SYNC_AT)).toBe('2026-12-20T11:25:51.000Z');
    expect(formatLastSyncIso(0)).toBe('1970-01-01T00:00:00.000Z');
  });

  it('кидает InfobusParseError на отрицательное и NaN', () => {
    expect(() => formatLastSync(-1)).toThrow(InfobusParseError);
    expect(() => formatLastSync(Number.NaN)).toThrow('lastSyncAt must be a non-negative');
    expect(() => formatLastSyncIso(Number.POSITIVE_INFINITY)).toThrow(InfobusParseError);
  });
});
