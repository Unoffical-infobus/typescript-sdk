import { describe, expect, it } from 'vitest';
import {
  HttpCore,
  InfobusApiError,
  InfobusClient,
  InfobusError,
  formatLastSync,
  formatLastSyncIso,
  formatLocation,
  formatPrediction,
  getMessage,
  parseLocation,
  parseProperties,
} from '../src';
import type { InfobusConfig, LocationPoint, Paginated, TimetableUrlParams } from '../src';
import { captureFetch, jsonResponse, textResponse } from './helpers/mockFetch';
import type { MockHandler } from './helpers/mockFetch';

/** Клиент на мок-транспорте: ответы по очереди, вызовы записываются. */
function makeClient(responses: readonly MockHandler[], config: InfobusConfig = {}) {
  const mock = captureFetch(responses);
  const client = new InfobusClient({ fetch: mock.fetch, ...config });
  return { client, calls: mock.calls };
}

function formBody(call: { init?: { body?: string } } | undefined): URLSearchParams {
  return new URLSearchParams(call?.init?.body ?? '');
}

describe('InfobusClient: конструктор', () => {
  it('дефолты не ломаются, когда передан только fetch', () => {
    const mock = captureFetch([]);
    const client = new InfobusClient({ fetch: mock.fetch });

    expect(client.core).toBeInstanceOf(HttpCore);
    expect(client.core.config.baseUrl).toBe('https://infobus.kz');
    expect(client.core.config.lang).toBe('ru');
    expect(client.core.config.timeoutMs).toBe(15_000);
    expect(client.core.config.fetch).toBe(mock.fetch);
  });

  it('уважает baseUrl из конфига', () => {
    const { client } = makeClient([], { baseUrl: 'https://mirror.test/' });
    expect(client.core.config.baseUrl).toBe('https://mirror.test');
  });

  it('берёт lang из конфига по умолчанию', async () => {
    const { client, calls } = makeClient([jsonResponse([])], { lang: 'kk' });

    await client.countries();

    expect(calls[0]?.url).toBe('https://infobus.kz/api/countries?lang=kk');
  });
});

describe('InfobusClient: гео', () => {
  it('countries() ходит на /api/countries с lang из конфига', async () => {
    const countries = [{ id: 1, code: 'KZ', name: 'Казахстан' }];
    const { client, calls } = makeClient([jsonResponse(countries)]);

    await expect(client.countries()).resolves.toEqual(countries);
    expect(calls[0]?.url).toBe('https://infobus.kz/api/countries?lang=ru');
    expect(calls[0]?.init?.method).toBe('GET');
  });

  it('countries(lang) переопределяет язык из конфига', async () => {
    const { client, calls } = makeClient([jsonResponse([])], { lang: 'kk' });

    await client.countries('en');

    expect(calls[0]?.url).toBe('https://infobus.kz/api/countries?lang=en');
  });

  it('cities(countryId) ходит на /api/countries/{id}/cities', async () => {
    const { client, calls } = makeClient([jsonResponse([])]);

    await client.cities(1);

    expect(calls[0]?.url).toBe('https://infobus.kz/api/countries/1/cities?lang=ru');
  });

  it('allCities() ходит на /cities', async () => {
    const { client, calls } = makeClient([jsonResponse([])]);

    await client.allCities('kk');

    expect(calls[0]?.url).toBe('https://infobus.kz/cities?lang=kk');
  });

  it('city(cityId) ходит на /cities/{id}', async () => {
    const { client, calls } = makeClient([jsonResponse({ id: 6 })]);

    await expect(client.city(6)).resolves.toEqual({ id: 6 });
    expect(calls[0]?.url).toBe('https://infobus.kz/cities/6?lang=ru');
  });
});

describe('InfobusClient: маршруты и остановки', () => {
  it('routes(cityId) ходит на /cities/{id}/routes', async () => {
    const routes = [{ busreportRouteId: 15, routeNumber: '1' }];
    const { client, calls } = makeClient([jsonResponse(routes)]);

    await expect(client.routes(6)).resolves.toEqual(routes);
    expect(calls[0]?.url).toBe('https://infobus.kz/cities/6/routes?lang=ru');
  });

  it('routeStations(cityId, routeId) ходит на /cities/{id}/routes/{rid}/stations', async () => {
    const { client, calls } = makeClient([jsonResponse([])]);

    await client.routeStations(6, 15, 'en');

    expect(calls[0]?.url).toBe('https://infobus.kz/cities/6/routes/15/stations?lang=en');
  });

  it('stationCatalog(cityId) ходит на /cities/{id}/stations', async () => {
    const { client, calls } = makeClient([jsonResponse([])]);

    await client.stationCatalog(6);

    expect(calls[0]?.url).toBe('https://infobus.kz/cities/6/stations?lang=ru');
  });

  it('routesAtStation() ходит на routesatstation и не добавляет lang', async () => {
    const { client, calls } = makeClient([jsonResponse([15, 54])]);

    await expect(client.routesAtStation(6, 472)).resolves.toEqual([15, 54]);
    expect(calls[0]?.url).toBe('https://infobus.kz/cities/6/stations/472/routesatstation');
  });

  it('routesAtStation() отдаёт null как есть', async () => {
    const { client } = makeClient([jsonResponse(null)]);

    await expect(client.routesAtStation(6, 999_999)).resolves.toBeNull();
  });
});

describe('InfobusClient: телеметрия', () => {
  it('busses(cityId, routeId) ходит на /busses без lang', async () => {
    const busses = [{ busId: 1, lat: 50.3, lon: 80.2 }];
    const { client, calls } = makeClient([jsonResponse(busses)]);

    await expect(client.busses(6, 15)).resolves.toEqual(busses);
    expect(calls[0]?.url).toBe('https://infobus.kz/cities/6/routes/15/busses');
  });

  it('routeAmount() возвращает голое число', async () => {
    const { client, calls } = makeClient([jsonResponse(45)]);

    await expect(client.routeAmount(6)).resolves.toBe(45);
    expect(calls[0]?.url).toBe('https://infobus.kz/cities/6/routeamount');
  });

  it('busAmounts() ходит на /busamounts', async () => {
    const amounts = { total: 10, onRoute: 7, lastSyncAt: 1_766_000_000 };
    const { client, calls } = makeClient([jsonResponse(amounts)]);

    await expect(client.busAmounts(6)).resolves.toEqual(amounts);
    expect(calls[0]?.url).toBe('https://infobus.kz/cities/6/busamounts');
  });
});

describe('InfobusClient: прогноз и путь', () => {
  it('prediction() ходит на /prediction без lang', async () => {
    const { client, calls } = makeClient([jsonResponse([])]);

    await client.prediction(6, 472);

    expect(calls[0]?.url).toBe('https://infobus.kz/cities/6/stations/472/prediction');
  });

  it('findPath() раскладывает from/to в query-параметры', async () => {
    const { client, calls } = makeClient([jsonResponse([])]);

    await client.findPath(6, { lat: 50.36, lng: 80.26 }, { lat: 50.37, lng: 80.27 });

    expect(calls[0]?.url).toBe(
      'https://infobus.kz/cities/6/pathsbwpoints' +
        '?sourceLat=50.36&sourceLng=80.26&targetLat=50.37&targetLng=80.27',
    );
  });
});

describe('InfobusClient: статистика', () => {
  it('sendRouteView() шлёт form-urlencoded в /statistic/add', async () => {
    const { client, calls } = makeClient([jsonResponse({})]);

    await client.sendRouteView({ cid: 6, rid: 15, rn: '1 - Мясокомбинат', t: 'web' });

    expect(calls[0]?.url).toBe('https://infobus.kz/statistic/add');
    expect(calls[0]?.init?.method).toBe('POST');
    expect(calls[0]?.init?.headers?.['content-type']).toContain(
      'application/x-www-form-urlencoded',
    );
    const body = formBody(calls[0]);
    expect(body.get('cid')).toBe('6');
    expect(body.get('rid')).toBe('15');
    expect(body.get('rn')).toBe('1 - Мясокомбинат');
    expect(body.get('t')).toBe('web');
  });

  it('sendStationView() шлёт cid/sid/sn', async () => {
    const { client, calls } = makeClient([jsonResponse({})]);

    await client.sendStationView({ cid: 6, sid: 472, sn: 'Мясокомбинат (3)', t: 'web' });

    const body = formBody(calls[0]);
    expect(body.get('cid')).toBe('6');
    expect(body.get('sid')).toBe('472');
    expect(body.get('sn')).toBe('Мясокомбинат (3)');
    expect(body.get('t')).toBe('web');
  });

  it('sendRouteView() пробрасывает ошибку валидации и не ходит в сеть', async () => {
    const { client, calls } = makeClient([]);

    await expect(
      client.sendRouteView({ cid: 6, rid: Number.NaN, rn: 'x', t: 'web' }),
    ).rejects.toBeInstanceOf(InfobusError);
    expect(calls).toHaveLength(0);
  });
});

describe('InfobusClient: i18n', () => {
  it('messages() по умолчанию берёт бандл языка из конфига', async () => {
    const { client, calls } = makeClient(
      [textResponse('Route=Route', 200, 'application/octet-stream')],
      { lang: 'en' },
    );

    await expect(client.messages()).resolves.toBe('Route=Route');
    expect(calls[0]?.url).toBe('https://infobus.kz/bundle/Messages_en.properties');
    expect(calls[0]?.init?.headers?.accept).toBe('text/plain');
  });

  it('messages(lang) переопределяет язык', async () => {
    const { client, calls } = makeClient([textResponse('A=\\u041C')]);

    await client.messages('kk');

    expect(calls[0]?.url).toBe('https://infobus.kz/bundle/Messages_kk.properties');
  });

  it('messagesParsed() возвращает разобранные ключи', async () => {
    const { client } = makeClient([
      textResponse('ArrivalPoint=\\u041F\\u0443\\u043D\\u043A\\u0442'),
    ]);

    await expect(client.messagesParsed('ru')).resolves.toEqual({ ArrivalPoint: 'Пункт' });
  });
});

describe('InfobusClient: инструменты', () => {
  it('timetableUrl() собирает ссылку на HTML-табло', () => {
    const { client } = makeClient([]);

    const url = client.timetableUrl({
      cityId: 6,
      stationId: 472,
      directionForward: true,
      stationName: 'Мясокомбинат (3)',
    });

    expect(url).toBe(
      'https://infobus.kz/timetable/?serviceURL=https://infobus.kz' +
        '&cid=6&sid=472&sdf=true&sn=%D0%9C%D1%8F%D1%81%D0%BE%D0%BA%D0%BE%D0%BC%D0%B1%D0%B8%D0%BD%D0%B0%D1%82%20(3)',
    );
  });

  it('timetableUrl() уважает serviceURL и срезает хвостовой слеш', () => {
    const { client } = makeClient([]);

    const url = client.timetableUrl({
      serviceURL: 'https://semey.test/',
      cityId: 6,
      stationId: 472,
      directionForward: false,
      stationName: 'X',
    });

    expect(url).toBe(
      'https://semey.test/timetable/?serviceURL=https://semey.test&cid=6&sid=472&sdf=false&sn=X',
    );
  });

  it('closedRoads() ходит на /closedroads с city и format', async () => {
    const page = { results: [], next: null };
    const { client, calls } = makeClient([jsonResponse(page)]);

    await expect(client.closedRoads(6)).resolves.toEqual(page);
    expect(calls[0]?.url).toBe(
      'https://infobus.kz/closedroads/cr/api/v1/roads/?format=json&city=6',
    );
  });

  it('transportTypes() ходит на /transport-types', async () => {
    const { client, calls } = makeClient([jsonResponse({ results: [], next: null })]);

    await client.transportTypes();

    expect(calls[0]?.url).toBe(
      'https://infobus.kz/closedroads/cr/api/v1/transport-types/?format=json',
    );
  });

  it('closedRoads() пробрасывает 404 от nginx как InfobusApiError', async () => {
    const { client } = makeClient([textResponse('404 page not found', 404)]);

    const failure = client.closedRoads(6);
    await expect(failure).rejects.toBeInstanceOf(InfobusApiError);
    await expect(failure).rejects.toMatchObject({ status: 404 });
  });
});

describe('InfobusClient: ошибки', () => {
  it('ошибка API доходит до вызывающего с телом', async () => {
    const { client, calls } = makeClient([jsonResponse({}, 404)]);

    const failure = client.countries();
    await expect(failure).rejects.toBeInstanceOf(InfobusApiError);
    await expect(failure).rejects.toMatchObject({
      status: 404,
      body: '{}',
      url: 'https://infobus.kz/api/countries?lang=ru',
    });
    expect(calls).toHaveLength(1);
  });

  it('обрыв сети приходит как InfobusError, а не InfobusApiError', async () => {
    const { client } = makeClient([new Error('socket hang up')]);

    const failure = client.city(6);
    await expect(failure).rejects.toBeInstanceOf(InfobusError);
    await expect(failure).rejects.not.toBeInstanceOf(InfobusApiError);
  });
});

describe('публичный API пакета', () => {
  it('утилиты доступны из корня и работают', () => {
    const points: LocationPoint[] = parseLocation('80.26137 50.36656, 80.25751 50.36961');
    expect(points).toEqual([
      { lat: 50.36656, lng: 80.26137 },
      { lat: 50.36961, lng: 80.25751 },
    ]);
    expect(formatLocation(points)).toBe('80.26137 50.36656, 80.25751 50.36961');

    expect(formatPrediction(72)).toBe('2 мин.');
    expect(formatLastSync(0).getTime()).toBe(0);
    expect(formatLastSyncIso(0)).toBe('1970-01-01T00:00:00.000Z');

    const messages = parseProperties('ArrivalPoint=\\u041F\\u0443\\u043D\\u043A\\u0442');
    expect(getMessage(messages, 'ArrivalPoint')).toBe('Пункт');
    expect(getMessage(messages, 'Missing', '—')).toBe('—');
  });

  it('типы TimetableUrlParams и Paginated доступны снаружи', () => {
    const params: TimetableUrlParams = {
      cityId: 6,
      stationId: 472,
      directionForward: true,
      stationName: 'X',
    };
    const page: Paginated<{ id: number }> = { results: [{ id: 1 }], next: null };

    expect(params.cityId).toBe(6);
    expect(page.results).toHaveLength(1);
  });
});
