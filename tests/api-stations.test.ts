import { readFileSync } from 'node:fs';

import { describe, expect, it } from 'vitest';

import { getRoutesAtStation, getRouteStations, getStationCatalog } from '../src/api/stations';
import { HttpCore } from '../src/core';
import { InfobusApiError } from '../src/errors';
import type { CityStation, Station } from '../src/types/stations';
import { captureFetch, jsonResponse } from './helpers/mockFetch';

function fixture(name: string): string {
  return readFileSync(new URL(`./fixtures/${name}`, import.meta.url), 'utf8');
}

/**
 * `GET /cities/6/routes/15/stations` дословно — вербатим
 * `get-cities-6-routes-15-stations-lang-ru.json`: 68 записей, две половины.
 */
const ROUTE_15_STATIONS = JSON.parse(
  fixture('get-cities-6-routes-15-stations-lang-ru.json'),
) as Station[];

/** Первые записи каталога города 54 дословно — `docs/20-reference/16-city-stations.md`. */
const CITY_54_STATIONS: CityStation[] = [
  { cityId: 54, id: 227, name: 'Аптека', description: 'Талдыкорган', lat: 0, lon: 0 },
  { cityId: 54, id: 228, name: 'Мкр. Ленина', description: '', lat: 0, lon: 0 },
  { cityId: 54, id: 229, name: 'Дачи "Уйтас"', description: '', lat: 0, lon: 0 },
  { cityId: 54, id: 232, name: 'Рахат', description: '', lat: 45.017237, lon: 78.375092 },
  {
    cityId: 54,
    id: 479,
    name: 'Фиалка',
    description: 'Табло',
    lat: 45.01987,
    lon: 78.37685,
  },
];

/** `GET /cities/6/stations/472/routesatstation` дословно. */
const STATION_472_ROUTES = [15, 54, 60, 99, 102, 105, 109, 127];

const GO_PARSE_500 = '{"code":500,"error":"strconv.ParseInt: parsing \\"abc\\": invalid syntax"}';

function coreWith(responses: Parameters<typeof captureFetch>[0]): {
  core: HttpCore;
  calls: { url: string }[];
} {
  const capture = captureFetch(responses);
  return { core: new HttpCore({ fetch: capture.fetch }), calls: capture.calls };
}

describe('getRouteStations', () => {
  it('бьёт в /cities/{cityId}/routes/{routeId}/stations', async () => {
    const { core, calls } = coreWith([jsonResponse(ROUTE_15_STATIONS)]);

    const stations = await getRouteStations(core, 6, 15);

    expect(stations).toHaveLength(68);
    expect(calls.map((call) => call.url)).toEqual([
      'https://infobus.kz/cities/6/routes/15/stations',
    ]);
  });

  it('отдаёт обе половины одним массивом со сквозной нумерацией', async () => {
    const { core } = coreWith([jsonResponse(ROUTE_15_STATIONS)]);

    const stations = await getRouteStations(core, 6, 15);

    expect(stations[0]).toEqual({
      id: 472,
      routeId: 15,
      lat: 50.36657,
      lon: 80.26139,
      name: 'Мясокомбинат (3)',
      sequenceNumber: 1,
      directionForward: true,
    });
    expect(stations[0]?.directionForward).toBe(true);
    expect(stations[35]?.sequenceNumber).toBe(36);
    expect(stations[36]?.sequenceNumber).toBe(37);
    expect(stations[36]?.directionForward).toBe(false);
    expect(stations[67]?.sequenceNumber).toBe(68);
    // одна и та же остановка дважды: тот же id, другое направление
    expect(stations[67]?.id).toBe(472);
  });

  it('передаёт lang, когда он задан', async () => {
    const { core, calls } = coreWith([jsonResponse([])]);

    await getRouteStations(core, 6, 15, 'kk');

    expect(calls[0]?.url).toBe('https://infobus.kz/cities/6/routes/15/stations?lang=kk');
  });

  it('несуществующий маршрут — пустой массив, а не ошибка', async () => {
    const { core } = coreWith([jsonResponse([])]);

    await expect(getRouteStations(core, 6, 999999)).resolves.toEqual([]);
  });

  it('пробрасывает 500 на нечисловой routeId', async () => {
    const { core } = coreWith([jsonResponse(JSON.parse(GO_PARSE_500), 500)]);

    await expect(getRouteStations(core, 6, 15)).rejects.toBeInstanceOf(InfobusApiError);
  });
});

describe('getStationCatalog', () => {
  it('бьёт в /cities/{cityId}/stations и отдаёт каталог как есть', async () => {
    const { core, calls } = coreWith([jsonResponse(CITY_54_STATIONS)]);

    await expect(getStationCatalog(core, 54)).resolves.toEqual(CITY_54_STATIONS);
    expect(calls.map((call) => call.url)).toEqual(['https://infobus.kz/cities/54/stations']);
  });

  it('не чинит нулевые координаты — это забота вызывающего', async () => {
    const { core } = coreWith([jsonResponse(CITY_54_STATIONS)]);

    const stations = await getStationCatalog(core, 54);

    expect(stations[0]?.lat).toBe(0);
    expect(stations[0]?.lon).toBe(0);
    expect(stations).toHaveLength(5);
  });

  it('передаёт lang в query, только когда он задан', async () => {
    const { core, calls } = coreWith([jsonResponse([]), jsonResponse([])]);

    await getStationCatalog(core, 6, 'ru');
    await getStationCatalog(core, 6);

    expect(calls[0]?.url).toBe('https://infobus.kz/cities/6/stations?lang=ru');
    expect(calls[1]?.url).toBe('https://infobus.kz/cities/6/stations');
  });

  it('пустой массив — валидный ответ для неизвестного города', async () => {
    const { core } = coreWith([jsonResponse([])]);

    await expect(getStationCatalog(core, 999)).resolves.toEqual([]);
  });
});

describe('getRoutesAtStation', () => {
  it('бьёт в /cities/{cityId}/stations/{stationId}/routesatstation', async () => {
    const { core, calls } = coreWith([jsonResponse(STATION_472_ROUTES)]);

    const routeIds = await getRoutesAtStation(core, 6, 472);

    expect(routeIds).toEqual([15, 54, 60, 99, 102, 105, 109, 127]);
    expect(calls.map((call) => call.url)).toEqual([
      'https://infobus.kz/cities/6/stations/472/routesatstation',
    ]);
  });

  it('возвращает null, а не пустой массив, для несуществующей остановки', async () => {
    const { core } = coreWith([jsonResponse(null)]);

    await expect(getRoutesAtStation(core, 6, 999999)).resolves.toBeNull();
  });

  it('пробрасывает 400 на нечисловой stationId', async () => {
    const { core } = coreWith([
      jsonResponse({ code: 400, error: 'strconv.ParseInt: parsing "abc": invalid syntax' }, 400),
    ]);

    const error = await getRoutesAtStation(core, 6, 472).catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(InfobusApiError);
    expect((error as InfobusApiError).status).toBe(400);
  });
});
