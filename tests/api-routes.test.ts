import { readFileSync } from 'node:fs';

import { describe, expect, it } from 'vitest';

import { getRoutes } from '../src/api/routes';
import { HttpCore } from '../src/core';
import { InfobusApiError } from '../src/errors';
import type { Route } from '../src/types/routes';
import { captureFetch, jsonResponse } from './helpers/mockFetch';

function fixture(name: string): string {
  return readFileSync(new URL(`./fixtures/${name}`, import.meta.url), 'utf8');
}

/** `GET /cities/53/routes` дословно — вербатим `get-cities-53-routes-lang-ru.json`. */
const CITY_53_ROUTES = JSON.parse(fixture('get-cities-53-routes-lang-ru.json')) as Route[];

/**
 * Расписание маршрута 15 (Семей) дословно — `docs/20-reference/05-routes.md`.
 * Вторая запись — тот же маршрут с пустыми временами у конечной.
 */
const SEMEY_ROUTES: Route[] = [
  {
    id: 32780230,
    cityId: 6,
    busreportRouteId: 15,
    routeName: 'Мясокомбинат - ТЛЦ Северный',
    routeNumber: '1',
    location: '80.26137 50.36656, 80.25751 50.36961, 80.25752 50.36961',
    bussesOnRoute: 6,
    schedule: {
      busCount: 8,
      interval: 17,
      startStation: { stationName: 'Мясокомбинат (3)', firstTime: '07:00', lastTime: '20:04' },
      endStation: { stationName: 'ТЛЦ Северный', firstTime: '07:00', lastTime: '20:04' },
    },
  },
  {
    id: 32780231,
    cityId: 6,
    busreportRouteId: 2,
    routeName: 'Хим.завод - п. Восточный',
    routeNumber: '2',
    location: '80.1 50.1, 80.2 50.2',
    bussesOnRoute: 0,
    schedule: {
      busCount: 7,
      interval: 15,
      startStation: { stationName: 'Контрольный кордон', firstTime: '07:00', lastTime: '20:04' },
      endStation: { stationName: 'ул.Центральная', firstTime: '', lastTime: '' },
    },
  },
];

const GO_PARSE_500 = '{"code":500,"error":"strconv.ParseInt: parsing \\"abc\\": invalid syntax"}';

function coreWith(responses: Parameters<typeof captureFetch>[0]): {
  core: HttpCore;
  calls: { url: string }[];
} {
  const capture = captureFetch(responses);
  return { core: new HttpCore({ fetch: capture.fetch }), calls: capture.calls };
}

describe('getRoutes', () => {
  it('бьёт в /cities/{id}/routes и отдаёт маршруты как есть', async () => {
    const { core, calls } = coreWith([jsonResponse(CITY_53_ROUTES)]);

    const routes = await getRoutes(core, 53);

    expect(routes).toEqual(CITY_53_ROUTES);
    expect(calls.map((call) => call.url)).toEqual(['https://infobus.kz/cities/53/routes']);
  });

  it('сохраняет серверные поля: routeNumber строкой, location без WKT', async () => {
    const { core } = coreWith([jsonResponse(CITY_53_ROUTES)]);

    const [route] = await getRoutes(core, 53);

    expect(route?.busreportRouteId).toBe(142);
    expect(route?.routeNumber).toBe('1');
    expect(route?.routeName).toBe('развозка');
    expect(route?.location.startsWith('LINESTRING')).toBe(false);
    expect(route?.location.startsWith('69.35852 53.27702')).toBe(true);
  });

  it('оставляет schedule объектом и допускает пустые времена', async () => {
    const { core } = coreWith([jsonResponse(SEMEY_ROUTES)]);

    const routes = await getRoutes(core, 6);

    expect(routes[0]?.schedule?.busCount).toBe(8);
    expect(routes[0]?.schedule?.startStation.stationName).toBe('Мясокомбинат (3)');
    expect(routes[1]?.schedule?.endStation.firstTime).toBe('');
  });

  it('оставляет schedule равным null', async () => {
    const { core } = coreWith([jsonResponse(CITY_53_ROUTES)]);

    const [route] = await getRoutes(core, 53);

    expect(route?.schedule).toBeNull();
  });

  it('передаёт lang в query, только когда он задан', async () => {
    const { core, calls } = coreWith([jsonResponse([]), jsonResponse([])]);

    await getRoutes(core, 6, 'en');
    await getRoutes(core, 6);

    expect(calls[0]?.url).toBe('https://infobus.kz/cities/6/routes?lang=en');
    expect(calls[1]?.url).toBe('https://infobus.kz/cities/6/routes');
  });

  it('пустой массив — валидный ответ для неизвестного города', async () => {
    const { core } = coreWith([jsonResponse([])]);

    await expect(getRoutes(core, 999)).resolves.toEqual([]);
  });

  it('пробрасывает 500 на нечисловой cityId', async () => {
    const { core } = coreWith([jsonResponse(JSON.parse(GO_PARSE_500), 500)]);

    const error = await getRoutes(core, 6).catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(InfobusApiError);
    expect((error as InfobusApiError).status).toBe(500);
    expect((error as InfobusApiError).code).toBe(500);
  });
});
