import { readFileSync } from 'node:fs';

import { describe, expect, it } from 'vitest';

import { InfobusParseError } from '../src/errors';
import { formatLocation, parseLocation } from '../src/utils/location';

/**
 * Первые три пары `location` маршрута 15 (Семей, `cityId=6`), как в
 * `docs/40-models/01-data-types.md`; вся строка — 529 пар.
 */
const ROUTE_15_HEAD = '80.26137 50.36656, 80.25751 50.36961, 80.25752 50.36961';

/** Начало `location` единственного маршрута города 53 из вербатима. */
const CITY_53_HEAD =
  '69.35852 53.27702, 69.35835 53.27810, 69.35831 53.27833, 69.35833 53.27840, 69.35840 53.27849';

function fixture(name: string): string {
  return readFileSync(new URL(`./fixtures/${name}`, import.meta.url), 'utf8');
}

describe('parseLocation: реальные ответы', () => {
  it('разбирает строку маршрута 15 в порядке lng lat', () => {
    expect(parseLocation(ROUTE_15_HEAD)).toEqual([
      { lat: 50.36656, lng: 80.26137 },
      { lat: 50.36961, lng: 80.25751 },
      { lat: 50.36961, lng: 80.25752 },
    ]);
  });

  it('разбирает строку маршрута города 53', () => {
    const points = parseLocation(CITY_53_HEAD);

    expect(points).toHaveLength(5);
    expect(points[0]).toEqual({ lat: 53.27702, lng: 69.35852 });
    expect(points[4]).toEqual({ lat: 53.27849, lng: 69.3584 });
  });

  it('переваривает всю строку маршрута 15: 529 точек', () => {
    const points = parseLocation(fixture('route15-location.txt').trim());

    expect(points).toHaveLength(529);
    expect(points[0]).toEqual({ lat: 50.36656, lng: 80.26137 });
    expect(points[528]).toEqual({ lat: 50.36658, lng: 80.26135 });

    for (const { lat, lng } of points) {
      expect(Number.isFinite(lat) && Number.isFinite(lng)).toBe(true);
      expect(Math.abs(lat)).toBeLessThanOrEqual(90);
      expect(Math.abs(lng)).toBeLessThanOrEqual(180);
    }
  });
});

describe('parseLocation: нормализация разделителей', () => {
  it('принимает перевод строки и табы вместо пробелов', () => {
    expect(parseLocation('80.26137\n50.36656,\t80.25751  50.36961')).toEqual([
      { lat: 50.36656, lng: 80.26137 },
      { lat: 50.36961, lng: 80.25751 },
    ]);
  });

  it('пропускает пустые куски от задвоенных и хвостовых запятых', () => {
    expect(parseLocation(' 80.26137 50.36656,, 80.25751 50.36961, ')).toHaveLength(2);
    expect(parseLocation(',80.26137 50.36656')).toEqual([{ lat: 50.36656, lng: 80.26137 }]);
  });

  it('понимает целые и отрицательные координаты', () => {
    expect(parseLocation('69 51, -3.5 -0.25')).toEqual([
      { lat: 51, lng: 69 },
      { lat: -0.25, lng: -3.5 },
    ]);
  });
});

describe('parseLocation: битые входы', () => {
  const broken: ReadonlyArray<readonly [name: string, location: string]> = [
    ['пустая строка', ''],
    ['одни пробелы', ' \n\t '],
    ['только запятые', ',,'],
    ['префикс WKT', 'LINESTRING (80.26137 50.36656, 80.25751 50.36961)'],
    ['одно число в паре', '80.26137'],
    ['три числа в паре', '80.26137 50.36656 12'],
    ['не числа', 'abc def'],
    ['NaN', 'NaN 50.36656'],
    ['Infinity', '80.26137 Infinity'],
    ['дробная запятая', '80,5 50,3'],
    ['экспонента', '8.026137e1 5.036656e1'],
    ['долгота вне диапазона', '200 50'],
    ['широта вне диапазона', '80 95'],
    ['хвостовой мусор в паре', '80.26137 50.36656°'],
  ];

  for (const [name, location] of broken) {
    it(`кидает InfobusParseError: ${name}`, () => {
      expect(() => parseLocation(location)).toThrow(InfobusParseError);
      expect(() => parseLocation(location)).toThrow(/location:/);
    });
  }

  it('в сообщении видно, какая пара не разобралась', () => {
    expect(() => parseLocation('80.26137 50.36656, abc def')).toThrow(
      '"abc def" is not a decimal number',
    );
    expect(() => parseLocation('80.26137 50.36656, 1 2 3')).toThrow(
      'expected a "lng lat" pair, got "1 2 3"',
    );
  });

  it('сообщение про пустой вход не пересказывает всю строку', () => {
    expect(() => parseLocation('')).toThrow('no coordinate pairs found');
  });
});

describe('formatLocation', () => {
  it('отдаёт пары lng lat с пятью знаками после запятой', () => {
    expect(formatLocation([{ lat: 50.36656, lng: 80.26137 }])).toBe('80.26137 50.36656');
    expect(formatLocation([{ lat: 50.4336, lng: 80.3136 }])).toBe('80.31360 50.43360');
  });

  it('округляет до пяти знаков', () => {
    expect(formatLocation([{ lat: 50.366567891, lng: 80.261371234 }])).toBe('80.26137 50.36657');
  });

  it('собирает строку через запятую с пробелом', () => {
    const points = [
      { lat: 50.36656, lng: 80.26137 },
      { lat: 50.36961, lng: 80.25751 },
    ];

    expect(formatLocation(points)).toBe('80.26137 50.36656, 80.25751 50.36961');
  });

  it('переживает круговой обход реальной строки без потерь', () => {
    const source = fixture('route15-location.txt').trim();
    const points = parseLocation(source);

    const roundTrip = parseLocation(formatLocation(points));
    expect(roundTrip).toHaveLength(points.length);
    expect(roundTrip).toEqual(points);
  });

  it('ругается на нечисловые координаты', () => {
    expect(() => formatLocation([{ lat: Number.NaN, lng: 80 }])).toThrow(InfobusParseError);
    expect(() => formatLocation([{ lat: 50, lng: Number.POSITIVE_INFINITY }])).toThrow(
      'non-finite coordinate',
    );
  });

  it('пустой массив даёт пустую строку', () => {
    expect(formatLocation([])).toBe('');
  });
});
