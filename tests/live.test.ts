/**
 * Живая проверка SDK против настоящего API infobus.kz.
 *
 * По умолчанию файл ничего не делает: без `INFOBUS_LIVE=1` `describeLive`
 * превращается в `describe.skip`, поэтому `npm test` остаётся офлайновым и в
 * сеть не ходит вообще. Живые запросы — только осознанно:
 *
 * ```bash
 * npm run test:live
 * INFOBUS_LIVE=1 INFOBUS_BASE_URL=https://infobus.kz npx vitest run tests/live.test.ts
 * ```
 *
 * Проверяются форма ответов и инварианты, а не числа, которые живут своей
 * жизнью: количество бортов, прогнозы и время синхронизации зависят от часа и
 * дня, для них — диапазоны и связи между полями. Списки стран, городов,
 * маршрутов и остановок стабильны, они сверяются по количеству: разошлось —
 * значит вендор обновил данные, и документацию пора перечитать.
 *
 * Бюджет — 18 запросов с паузой 150 мс между ними: очередь в чужой сервер тут
 * ни к чему.
 */
import { describe, expect, it } from 'vitest';

import { getAllCities, getCities, getCity, getCountries } from '../src/api/geo';
import { findPath } from '../src/api/path';
import { getPrediction } from '../src/api/prediction';
import { getRoutes } from '../src/api/routes';
import { getRouteStations, getRoutesAtStation, getStationCatalog } from '../src/api/stations';
import { getBusAmounts, getBusses, getRouteAmount } from '../src/api/telemetry';
import { HttpCore } from '../src/core';
import { InfobusApiError } from '../src/errors';
import type { Prediction, Route } from '../src/types';
import { parseProperties } from '../src/utils/properties';

/** Живые запросы включаются только явным флагом: иначе файл целиком skip. */
const LIVE = process.env.INFOBUS_LIVE === '1';

/** Хост сервиса; меняется, когда гоняем смоук против песочницы. */
const BASE_URL = process.env.INFOBUS_BASE_URL ?? 'https://infobus.kz';

/** Семей: самый полный набор данных в сервисе. */
const CITY_ID = 6;

/** `busreportRouteId` маршрута «1» в Семее — не путать с номером маршрута. */
const ROUTE_ID = 15;

/** Остановка «Мясокомбинат (3)» в Семее. */
const STATION_ID = 472;

/** Центр Семея из `getCity`: от него ищем путь. */
const CITY_CENTER = { lat: 50.4166, lng: 80.2562 };

const PAUSE_MS = 150;
const REQUEST_TIMEOUT_MS = 30_000;
const TEST_TIMEOUT_MS = 60_000;

const describeLive = LIVE ? describe : describe.skip;

const core = new HttpCore({ baseUrl: BASE_URL, timeoutMs: REQUEST_TIMEOUT_MS, lang: 'ru' });

let lastRequestAt = 0;

/**
 * Выполняет запрос не чаще, чем раз в {@link PAUSE_MS}.
 *
 * Тесты в файле идут последовательно, поэтому одна отметка времени на модуль
 * работает как общая очередь.
 */
async function paced<T>(request: () => Promise<T>): Promise<T> {
  const wait = lastRequestAt + PAUSE_MS - Date.now();
  if (wait > 0) {
    await new Promise((resolve) => setTimeout(resolve, wait));
  }
  try {
    return await request();
  } finally {
    lastRequestAt = Date.now();
  }
}

/** Дожидается отказа и проверяет, что это ошибка API, а не что попало. */
async function apiFailure(request: Promise<unknown>): Promise<InfobusApiError> {
  try {
    await request;
  } catch (error) {
    expect(error).toBeInstanceOf(InfobusApiError);
    return error as InfobusApiError;
  }
  throw new Error('ожидался отказ, но запрос выполнился');
}

/** Поля, которых не хватает в записи; пустой массив — форма сошлась. */
function missingKeys(value: object, keys: readonly string[]): string[] {
  return keys.filter((key) => !Object.hasOwn(value, key));
}

/** `getRoutes` нужен ещё и `getRouteAmount`, чтобы сверить число со списком. */
let routes: Route[] | undefined;

describeLive('live api: Семей', () => {
  it(
    'getCountries: четыре страны, включая KZ',
    async () => {
      const countries = await paced(() => getCountries(core));

      expect(Array.isArray(countries)).toBe(true);
      expect(countries).toHaveLength(4);
      expect(countries.map((country) => country.code)).toEqual(
        expect.arrayContaining(['KZ', 'AA']),
      );
      for (const country of countries) {
        expect(missingKeys(country, ['id', 'code', 'name'])).toEqual([]);
        expect(typeof country.name).toBe('string');
        expect(country.name.length).toBeGreaterThan(0);
      }
      expect(new Set(countries.map((country) => country.id)).size).toBe(countries.length);
    },
    TEST_TIMEOUT_MS,
  );

  it(
    'getCities: 13 городов Казахстана, Семей среди них',
    async () => {
      const cities = await paced(() => getCities(core, 1));

      expect(cities).toHaveLength(13);
      expect(cities.map((city) => city.id)).toContain(CITY_ID);
      for (const city of cities) {
        expect(missingKeys(city, ['id', 'name', 'serviceURL'])).toEqual([]);
        expect(city.serviceURL.startsWith('http')).toBe(true);
      }
    },
    TEST_TIMEOUT_MS,
  );

  it(
    'getAllCities: 18 городов сервиса, у каждого полная карточка',
    async () => {
      const cities = await paced(() => getAllCities(core));

      expect(cities).toHaveLength(18);
      expect(new Set(cities.map((city) => city.id)).size).toBe(cities.length);

      for (const city of cities) {
        expect(
          missingKeys(city, [
            'id',
            'name',
            'lat',
            'lon',
            'mapZoom',
            'mapLayers',
            'message',
            'displayMessage',
          ]),
        ).toEqual([]);
        expect(Number.isFinite(city.lat)).toBe(true);
        expect(Number.isFinite(city.lon)).toBe(true);
        expect(Array.isArray(city.mapLayers)).toBe(true);
        expect(city.mapLayers.length).toBeGreaterThan(0);
        expect(typeof city.message).toBe('string');
        expect(typeof city.displayMessage).toBe('boolean');
      }
    },
    TEST_TIMEOUT_MS,
  );

  it(
    'getCity: карточка Семея с центром в Казахстане',
    async () => {
      const city = await paced(() => getCity(core, CITY_ID));

      expect(city.id).toBe(CITY_ID);
      expect(city.name).toBe('Семей');
      // широта/долгота не перепутаны: у Семея lon заведомо больше lat
      expect(city.lat).toBeGreaterThan(40);
      expect(city.lat).toBeLessThan(56);
      expect(city.lon).toBeGreaterThan(46);
      expect(city.lon).toBeLessThan(88);
      expect(city.mapZoom).toBeGreaterThan(0);
      expect(city.mapZoom).toBeLessThanOrEqual(20);
      expect(city.mapLayers.length).toBeGreaterThan(0);
      expect(typeof city.displayMessage).toBe('boolean');
    },
    TEST_TIMEOUT_MS,
  );

  it(
    'getStationCatalog: 932 остановки, часть без координат',
    async () => {
      const catalog = await paced(() => getStationCatalog(core, CITY_ID));

      expect(catalog).toHaveLength(932);

      let withoutCoords = 0;
      for (const station of catalog) {
        expect(missingKeys(station, ['cityId', 'id', 'name', 'description', 'lat', 'lon'])).toEqual(
          [],
        );
        expect(station.cityId).toBe(CITY_ID);
        expect(Number.isFinite(station.lat)).toBe(true);
        expect(Number.isFinite(station.lon)).toBe(true);
        if (station.lat === 0 && station.lon === 0) {
          withoutCoords += 1;
        }
      }
      // вендор отдаёт часть остановок без геометрии — это норма, а не битые числа
      expect(withoutCoords).toBeGreaterThan(0);
      expect(new Set(catalog.map((station) => station.id)).size).toBe(catalog.length);
    },
    TEST_TIMEOUT_MS,
  );

  it(
    'getRoutes: 45 маршрутов с ниткой и ключом busreportRouteId',
    async () => {
      routes = await paced(() => getRoutes(core, CITY_ID));

      expect(routes).toHaveLength(45);
      expect(routes.map((route) => route.busreportRouteId)).toContain(ROUTE_ID);

      for (const route of routes) {
        expect(
          missingKeys(route, [
            'id',
            'cityId',
            'busreportRouteId',
            'routeName',
            'routeNumber',
            'location',
            'bussesOnRoute',
            'schedule',
          ]),
        ).toEqual([]);
        expect(route.cityId).toBe(CITY_ID);
        // номер маршрута — строка: встречаются «А-Ш» и ведущие нули
        expect(typeof route.routeNumber).toBe('string');
        // location — не WKT, а пары «lon lat» через запятую
        expect(route.location).not.toContain('LINESTRING');
        expect(route.location).toContain(', ');
        expect(route.schedule === null || typeof route.schedule === 'object').toBe(true);
      }
    },
    TEST_TIMEOUT_MS,
  );

  it(
    'getRouteStations: 68 остановок, 36 прямых, 472 в обе стороны',
    async () => {
      const stations = await paced(() => getRouteStations(core, CITY_ID, ROUTE_ID));

      expect(stations).toHaveLength(68);
      expect(stations.filter((station) => station.directionForward)).toHaveLength(36);
      // sequenceNumber сквозной через оба направления: 1…68 без дыр
      expect(stations.map((station) => station.sequenceNumber)).toEqual(
        Array.from({ length: stations.length }, (_, index) => index + 1),
      );

      for (const station of stations) {
        expect(
          missingKeys(station, ['id', 'routeId', 'lat', 'lon', 'name', 'sequenceNumber']),
        ).toEqual([]);
        expect(station.routeId).toBe(ROUTE_ID);
        expect(typeof station.directionForward).toBe('boolean');
      }

      // одна физическая остановка в кольце встречается дважды — по одной на направление
      const sameStop = stations.filter((station) => station.id === STATION_ID);
      expect(sameStop).toHaveLength(2);
      expect(new Set(sameStop.map((station) => station.directionForward)).size).toBe(2);
    },
    TEST_TIMEOUT_MS,
  );

  it(
    'getBusses: массив бортов правильной формы',
    async () => {
      const busses = await paced(() => getBusses(core, CITY_ID, ROUTE_ID));

      expect(Array.isArray(busses)).toBe(true);
      // ночью на линии может быть пусто — пустой массив это норма
      for (const bus of busses) {
        expect(
          missingKeys(bus, [
            'id',
            'cityId',
            'busreportRouteId',
            'imei',
            'name',
            'direction',
            'speed',
            'lat',
            'lon',
            'invalidAdapted',
            'offline',
            'filling',
            'updated_at',
          ]),
        ).toEqual([]);
        expect(bus.busreportRouteId).toBe(ROUTE_ID);
        expect(typeof bus.imei).toBe('string');
        expect(bus.imei.length).toBeGreaterThan(0);
        expect(typeof bus.offline).toBe('boolean');
        expect(Number.isFinite(bus.lat)).toBe(true);
        expect(Number.isFinite(bus.lon)).toBe(true);
        // updated_at — ISO-строка, а не unix-метка
        expect(Number.isNaN(Date.parse(bus.updated_at))).toBe(false);

        if (bus.filling !== null) {
          expect(
            missingKeys(bus.filling, ['capacity', 'filling', 'percentage', 'updated_at']),
          ).toEqual([]);
          expect(bus.filling.percentage).toBeGreaterThanOrEqual(0);
          expect(bus.filling.percentage).toBeLessThanOrEqual(100);
        }
      }
    },
    TEST_TIMEOUT_MS,
  );

  it(
    'getRoutesAtStation: массив busreportRouteId через остановку',
    async () => {
      const routeIds = await paced(() => getRoutesAtStation(core, CITY_ID, STATION_ID));

      expect(Array.isArray(routeIds)).toBe(true);
      expect(routeIds).not.toBeNull();
      expect(routeIds).toContain(ROUTE_ID);
      for (const routeId of routeIds ?? []) {
        expect(Number.isInteger(routeId)).toBe(true);
      }
    },
    TEST_TIMEOUT_MS,
  );

  it(
    'getPrediction: строки прогноза из 11 полей',
    async () => {
      const predictions = await paced(() => getPrediction(core, CITY_ID, STATION_ID));

      expect(Array.isArray(predictions)).toBe(true);
      // ночью прогнозов нет — пустой массив это норма
      for (const prediction of predictions) {
        expectPrediction(prediction);
      }
    },
    TEST_TIMEOUT_MS,
  );

  it(
    'getRouteAmount: голое число, совпадает с длиной списка маршрутов',
    async () => {
      if (routes === undefined) {
        throw new Error('getRoutes должен выполниться раньше getRouteAmount');
      }
      const amount = await paced(() => getRouteAmount(core, CITY_ID));

      expect(typeof amount).toBe('number');
      expect(Number.isInteger(amount)).toBe(true);
      expect(amount).toBe(routes.length);
    },
    TEST_TIMEOUT_MS,
  );

  it(
    'getBusAmounts: секунды в lastSyncAt, onRoute не больше total',
    async () => {
      const amounts = await paced(() => getBusAmounts(core, CITY_ID));

      expect(missingKeys(amounts, ['lastSyncAt', 'onRoute', 'total'])).toEqual([]);
      // секунды, а не миллисекунды: миллисекунды дали бы 1970 год.
      // синхронизация может отставать на часы (ночь, тихий маршрут) — сутки запаса
      expect(amounts.lastSyncAt).toBeGreaterThan(1_600_000_000);
      expect(amounts.lastSyncAt).toBeLessThan(Date.now() / 1000 + 86_400);
      expect(Number.isInteger(amounts.onRoute)).toBe(true);
      expect(Number.isInteger(amounts.total)).toBe(true);
      expect(amounts.onRoute).toBeGreaterThanOrEqual(0);
      expect(amounts.onRoute).toBeLessThanOrEqual(amounts.total);
    },
    TEST_TIMEOUT_MS,
  );

  it(
    'findPath: варианты проезда между двумя точками центра',
    async () => {
      const options = await paced(() =>
        findPath(core, CITY_ID, CITY_CENTER, {
          lat: CITY_CENTER.lat + 0.01,
          lng: CITY_CENTER.lng + 0.01,
        }),
      );

      expect(Array.isArray(options)).toBe(true);
      // «путь не проложен» — это тоже валидный ответ, поэтому пустой массив не бракуем
      for (const option of options) {
        expect(Array.isArray(option)).toBe(true);
        expect(option.length).toBeGreaterThan(0);

        for (const step of option) {
          expect(
            missingKeys(step, ['departure_stop', 'arrival_stop', 'route', 'num_stops']),
          ).toEqual([]);
          expect(step.num_stops).toBeGreaterThanOrEqual(0);
          // номер маршрута — строка («А-Ш» числом не станет)
          expect(typeof step.route.number).toBe('string');

          for (const stop of [step.departure_stop, step.arrival_stop]) {
            expect(typeof stop.id).toBe('number');
            // в путях ключи именно lat/lng, а не lon
            expect(Number.isFinite(stop.location.lat)).toBe(true);
            expect(Number.isFinite(stop.location.lng)).toBe(true);
          }
        }
      }
    },
    TEST_TIMEOUT_MS,
  );

  it(
    'getMessages: бандл ru — 38 ключей с раскодированными \\uXXXX',
    async () => {
      const messages = await paced(() => readBundle(core, 'ru'));
      const props = parseProperties(messages);

      expect(Object.keys(props)).toHaveLength(38);
      expect(props['ArrivalPoint']).toBe('Пункт назначения');
      // эскейпы должны быть раскодированы, а не остаться текстом
      expect(Object.values(props).some((value) => value.includes('\\u'))).toBe(false);
    },
    TEST_TIMEOUT_MS,
  );

  it(
    'getMessages: бандл en — те же 38 ключей без эскейпов',
    async () => {
      const messages = await paced(() => readBundle(core, 'en'));
      const props = parseProperties(messages);

      expect(Object.keys(props)).toHaveLength(38);
      expect(props['City']).toMatch(/^[\x20-\x7E]+$/);
    },
    TEST_TIMEOUT_MS,
  );

  it(
    'контракт ошибок: неизвестный город — 404 и тело {}',
    async () => {
      const error = await apiFailure(paced(() => getCity(core, 999_999)));

      expect(error.status).toBe(404);
      expect(error.body.trim()).toBe('{}');
    },
    TEST_TIMEOUT_MS,
  );

  it(
    'контракт ошибок: нечисловой cityId — 400 с Go-ошибкой',
    async () => {
      const error = await apiFailure(paced(() => getCity(core, 'abc' as unknown as number)));

      expect(error.status).toBe(400);
      expect(error.detail).toContain('strconv.ParseInt');
    },
    TEST_TIMEOUT_MS,
  );

  it(
    'контракт ошибок: неизвестная остановка — null, а не []',
    async () => {
      const routeIds = await paced(() => getRoutesAtStation(core, CITY_ID, 999_999));

      expect(routeIds).toBeNull();
    },
    TEST_TIMEOUT_MS,
  );
});

/** Одиннадцать полей прогноза, единицы и диапазоны по документации. */
function expectPrediction(prediction: Prediction): void {
  expect(
    missingKeys(prediction, [
      'routeId',
      'stationId',
      'busIMEI',
      'prediction',
      'distance',
      'avgSpeed',
      'speed',
      'reverse',
      'mainPrediction',
      'generatedTime',
      'messageTime',
    ]),
  ).toEqual([]);
  expect(Object.keys(prediction)).toHaveLength(11);

  expect(prediction.stationId).toBe(STATION_ID);
  expect(prediction.prediction).toBeGreaterThanOrEqual(0);
  expect(prediction.distance).toBeGreaterThanOrEqual(0);
  // -1 — «скорость неизвестна», не отрицательное расстояние
  expect(prediction.speed).toBeGreaterThanOrEqual(-1);
  expect(typeof prediction.reverse).toBe('boolean');
  expect(typeof prediction.mainPrediction).toBe('boolean');
  // generatedTime — миллисекунды, а не секунды
  expect(prediction.generatedTime).toBeGreaterThan(1_600_000_000_000);
  expect(prediction.generatedTime).toBeLessThan(Date.now() + 60_000);
  expect(prediction.messageTime).toBeGreaterThan(1_600_000_000_000);
}

/**
 * Текст языкового бандла.
 *
 * `getMessages` в SDK пока нет: `HttpCore.get` разбирает тело как JSON, а бандл
 * приходит `application/octet-stream` и не JSON. Поэтому берём готовый URL из
 * `core.url()` и читаем текст как есть — проверяется реальный хост и разбор
 * `parseProperties`, а не выдуманный контракт. Когда модуль i18n появится,
 * здесь останется один вызов `getMessages(core, lang)`.
 */
async function readBundle(http: HttpCore, lang: 'ru' | 'en'): Promise<string> {
  const url = http.url(`/bundle/Messages_${lang}.properties`);
  const response = await fetch(url, { headers: { accept: 'text/plain' } });
  const body = await response.text();

  if (!response.ok) {
    throw new InfobusApiError({ status: response.status, url, body });
  }
  return body;
}
