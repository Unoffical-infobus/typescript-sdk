import { describe, expect, it } from 'vitest';

import { getBusAmounts, getBusses, getRouteAmount } from '../src/api/telemetry';
import { HttpCore, InfobusApiError, InfobusError } from '../src/index';
import { captureFetch, jsonResponse, textResponse } from './helpers/mockFetch';

const JSON_UTF8 = 'application/json; charset=utf-8';

/** Дословный `/cities/6/routes/15/busses`: Семей, 8 бортов, снят 2026-12-20. */
const BUSES_SEMEY =
  '[{"id":5812045671,"cityId":6,"busreportRouteId":15,"imei":"863151075648987","name":"112LF02","direction":97,"speed":0,"lat":50.43481,"lon":80.3136,"invalidAdapted":false,"offline":true,"filling":null,"updated_at":"2026-12-20T11:25:51.991476Z"},{"id":5812047312,"cityId":6,"busreportRouteId":15,"imei":"860103065267768","name":"065AI18/M28P","direction":55,"speed":0,"lat":50.43521,"lon":80.31227,"invalidAdapted":false,"offline":true,"filling":null,"updated_at":"2026-12-20T11:25:51.991476Z"},{"id":5812047315,"cityId":6,"busreportRouteId":15,"imei":"860103065306699","name":"062AI18/M1P","direction":140,"speed":33,"lat":50.367603,"lon":80.259528,"invalidAdapted":true,"offline":false,"filling":null,"updated_at":"2026-12-20T11:50:00.171216Z"},{"id":5812047316,"cityId":6,"busreportRouteId":15,"imei":"860103065172786","name":"877AB18/M1P","direction":289,"speed":0,"lat":50.366387,"lon":80.261437,"invalidAdapted":true,"offline":true,"filling":null,"updated_at":"2026-12-20T11:44:37.231784Z"},{"id":5812047318,"cityId":6,"busreportRouteId":15,"imei":"863151075597325","name":"188LF02/M1","direction":345,"speed":22,"lat":50.399267,"lon":80.220802,"invalidAdapted":false,"offline":false,"filling":null,"updated_at":"2026-12-20T11:50:20.166565Z"},{"id":5812047319,"cityId":6,"busreportRouteId":15,"imei":"863151075538410","name":"199LF02/M1","direction":225,"speed":39,"lat":50.409697,"lon":80.244362,"invalidAdapted":true,"offline":false,"filling":null,"updated_at":"2026-12-20T11:50:20.116555Z"},{"id":5812205550,"cityId":6,"busreportRouteId":15,"imei":"863151075566544","name":"342AI18/M1","direction":120,"speed":33,"lat":50.451673,"lon":80.259237,"invalidAdapted":true,"offline":false,"filling":null,"updated_at":"2026-12-20T11:50:10.231295Z"},{"id":5812266406,"cityId":6,"busreportRouteId":15,"imei":"860103065301260","name":"879AB18/M34P","direction":55,"speed":0,"lat":50.366283,"lon":80.26149,"invalidAdapted":true,"offline":true,"filling":null,"updated_at":"2026-12-20T11:45:59.364794Z"}]';

/** Дословный борт из Кокшетау (`cityId=13`, маршрут 1) — единственный пример с заполненным `filling`. */
const BUS_KOKSHETAU =
  '[{"id":5812273452,"cityId":13,"busreportRouteId":1,"imei":"867157048423255","name":"76","direction":72,"speed":4,"lat":53.28807,"lon":69.418548,"invalidAdapted":true,"offline":false,"filling":{"capacity":70,"filling":9,"percentage":12,"updated_at":"2026-12-20T11:48:49Z"},"updated_at":"2026-12-20T11:50:24.125558Z"}]';

/** Дословные тела ошибок сервера. */
const GO_PARSE_500 = '{"code":500,"error":"strconv.ParseInt: parsing \\"abc\\": invalid syntax"}';

describe('getBusses: URL и запрос', () => {
  it('идёт по пути маршрута и не передаёт lang', async () => {
    const { fetch, calls } = captureFetch([textResponse(BUSES_SEMEY, 200, JSON_UTF8)]);
    const core = new HttpCore({ fetch });

    await getBusses(core, 6, 15);

    expect(calls).toHaveLength(1);
    expect(calls[0]?.url).toBe('https://infobus.kz/cities/6/routes/15/busses');
    expect(calls[0]?.init?.method).toBe('GET');
    expect(calls[0]?.url).not.toContain('lang=');
  });

  it('подставляет id из аргументов, а не хардкод', async () => {
    const { fetch, calls } = captureFetch([textResponse(BUSES_SEMEY, 200, JSON_UTF8)]);
    const core = new HttpCore({ fetch });

    await getBusses(core, 53, 7);

    expect(calls[0]?.url).toBe('https://infobus.kz/cities/53/routes/7/busses');
  });
});

describe('getBusses: тело ответа', () => {
  it('отдаёт массив бортов ровно как пришёл', async () => {
    const { fetch } = captureFetch([textResponse(BUSES_SEMEY, 200, JSON_UTF8)]);
    const core = new HttpCore({ fetch });

    const busses = await getBusses(core, 6, 15);

    expect(busses).toHaveLength(8);
    expect(busses[0]).toMatchObject({
      id: 5812045671,
      cityId: 6,
      busreportRouteId: 15,
      imei: '863151075648987',
      name: '112LF02',
      direction: 97,
      speed: 0,
      lat: 50.43481,
      lon: 80.3136,
      invalidAdapted: false,
      offline: true,
      updated_at: '2026-12-20T11:25:51.991476Z',
    });
  });

  it('оставляет filling: null явным null, а не undefined', async () => {
    const { fetch } = captureFetch([textResponse(BUSES_SEMEY, 200, JSON_UTF8)]);
    const core = new HttpCore({ fetch });

    const busses = await getBusses(core, 6, 15);

    expect(busses.every((bus) => bus.filling === null)).toBe(true);
    expect(busses.every((bus) => 'filling' in bus)).toBe(true);
  });

  it('сохраняет объект filling, когда датчик салона есть', async () => {
    const { fetch } = captureFetch([textResponse(BUS_KOKSHETAU, 200, JSON_UTF8)]);
    const core = new HttpCore({ fetch });

    const [bus] = await getBusses(core, 13, 1);

    expect(bus?.filling).toEqual({
      capacity: 70,
      filling: 9,
      percentage: 12,
      updated_at: '2026-12-20T11:48:49Z',
    });
  });

  it('id больше 2^32 остаётся точным числом', async () => {
    const { fetch } = captureFetch([textResponse(BUSES_SEMEY, 200, JSON_UTF8)]);
    const core = new HttpCore({ fetch });

    const busses = await getBusses(core, 6, 15);

    expect(busses[0]?.id).toBe(5812045671);
    expect(Number.isSafeInteger(busses[0]?.id)).toBe(true);
  });

  it('пустой массив остаётся массивом, не null', async () => {
    const { fetch } = captureFetch([textResponse('[]', 200, JSON_UTF8)]);
    const core = new HttpCore({ fetch });

    const busses = await getBusses(core, 16, 43);

    expect(Array.isArray(busses)).toBe(true);
    expect(busses).toEqual([]);
  });
});

describe('getBusses: ошибки', () => {
  it('нечисловой id — 500, а не 400, и это InfobusApiError', async () => {
    const { fetch, calls } = captureFetch([textResponse(GO_PARSE_500, 500, JSON_UTF8)]);
    const core = new HttpCore({ fetch });

    const promise = getBusses(core, 6, Number.NaN);

    await expect(promise).rejects.toBeInstanceOf(InfobusApiError);
    await expect(promise).rejects.toBeInstanceOf(InfobusError);
    await expect(promise).rejects.toMatchObject({
      status: 500,
      code: 500,
      detail: 'strconv.ParseInt: parsing "abc": invalid syntax',
      url: 'https://infobus.kz/cities/6/routes/NaN/busses',
    });
    expect(calls).toHaveLength(1);
  });

  it('404 на несуществующий путь приходит как есть', async () => {
    const { fetch } = captureFetch([textResponse('404 page not found', 404)]);
    const core = new HttpCore({ fetch });

    await expect(getBusses(core, 6, 15)).rejects.toMatchObject({
      status: 404,
      detail: '404 page not found',
    });
  });
});

describe('getRouteAmount', () => {
  it('отдаёт голое число, а не объект', async () => {
    const { fetch, calls } = captureFetch([textResponse('45', 200, JSON_UTF8)]);
    const core = new HttpCore({ fetch });

    const amount = await getRouteAmount(core, 6);

    expect(calls[0]?.url).toBe('https://infobus.kz/cities/6/routeamount');
    expect(calls[0]?.url).not.toContain('lang=');
    expect(amount).toBe(45);
    expect(typeof amount).toBe('number');
  });

  it('неизвестный город — 0, не ошибка', async () => {
    const { fetch } = captureFetch([jsonResponse(0)]);
    const core = new HttpCore({ fetch });

    await expect(getRouteAmount(core, 999)).resolves.toBe(0);
  });

  it('нечисловой cityId пробрасывается как InfobusApiError 500', async () => {
    const { fetch } = captureFetch([textResponse(GO_PARSE_500, 500, JSON_UTF8)]);
    const core = new HttpCore({ fetch });

    await expect(getRouteAmount(core, 6)).rejects.toMatchObject({
      status: 500,
      code: 500,
    });
  });
});

describe('getBusAmounts', () => {
  it('отдаёт счётчики и unix-секунды синхронизации', async () => {
    const body = '{"lastSyncAt":1797765951,"onRoute":230,"total":246}';
    const { fetch, calls } = captureFetch([textResponse(body, 200, JSON_UTF8)]);
    const core = new HttpCore({ fetch });

    const amounts = await getBusAmounts(core, 6);

    expect(calls[0]?.url).toBe('https://infobus.kz/cities/6/busamounts');
    expect(amounts).toEqual({ lastSyncAt: 1797765951, onRoute: 230, total: 246 });
    // секунды, не миллисекунды: 10 цифр, а не 13
    expect(String(amounts.lastSyncAt)).toHaveLength(10);
  });

  it('город без телеметрии — нули, и ничего не выдумывает', async () => {
    const body = '{"lastSyncAt":1797767415,"onRoute":0,"total":0}';
    const { fetch } = captureFetch([textResponse(body, 200, JSON_UTF8)]);
    const core = new HttpCore({ fetch });

    const amounts = await getBusAmounts(core, 1);

    expect(amounts).toEqual({ lastSyncAt: 1797767415, onRoute: 0, total: 0 });
    expect(amounts).not.toHaveProperty('offRoute');
  });

  it('ошибку 500 пробрасывает', async () => {
    const { fetch } = captureFetch([textResponse(GO_PARSE_500, 500, JSON_UTF8)]);
    const core = new HttpCore({ fetch });

    await expect(getBusAmounts(core, 6)).rejects.toMatchObject({ status: 500, code: 500 });
  });
});
