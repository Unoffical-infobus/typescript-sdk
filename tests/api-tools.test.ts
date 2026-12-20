import { describe, expect, it } from 'vitest';

import { getClosedRoads, getTransportTypes, timetableUrl } from '../src/api/tools';
import { HttpCore, InfobusApiError, InfobusError } from '../src/index';
import { captureFetch, jsonResponse, textResponse } from './helpers/mockFetch';

/** Дословный адрес табло из `docs/20-reference/13-timetable.md`. */
const DOC_TIMETABLE_URL =
  'https://infobus.kz/timetable/?serviceURL=https://infobus.kz&cid=6&sid=472&sdf=true&sn=%D0%9C%D1%8F%D1%81%D0%BE%D0%BA%D0%BE%D0%BC%D0%B1%D0%B8%D0%BD%D0%B0%D1%82%20(3)';

/** Тот же 404 от nginx, что отдаёт closedroads, — вербатим 169 байт. */
const NGINX_404 = [
  '<html>',
  '<head><title>404 Not Found</title></head>',
  '<body bgcolor="white">',
  '<center><h1>404 Not Found</h1></center>',
  '<hr><center>nginx/1.14.2</center>',
  '</body>',
  '</html>',
].join('\n');

const STATION_472 = {
  cityId: 6,
  stationId: 472,
  directionForward: true,
  stationName: 'Мясокомбинат (3)',
} as const;

describe('timetableUrl', () => {
  it('собирает ссылку дословно как в доке', () => {
    expect(timetableUrl(STATION_472)).toBe(DOC_TIMETABLE_URL);
  });

  it('кодирует кириллицу и скобки, а пробел — как %20, не +', () => {
    const url = timetableUrl(STATION_472);

    expect(url).toContain(
      'sn=%D0%9C%D1%8F%D1%81%D0%BE%D0%BA%D0%BE%D0%BC%D0%B1%D0%B8%D0%BD%D0%B0%D1%82%20(3)',
    );
    expect(url).not.toContain('+');
    expect(url).not.toContain('Мясокомбинат');
  });

  it('обратное направление уходит как sdf=false', () => {
    const url = timetableUrl({ ...STATION_472, directionForward: false });

    expect(url).toContain('&sdf=false&');
    expect(url).not.toContain('sdf=true');
  });

  it('подставляет свои id, а не хардкод', () => {
    const url = timetableUrl({ ...STATION_472, cityId: 53, stationId: 10 });

    expect(url).toContain('&cid=53&');
    expect(url).toContain('&sid=10&');
  });

  it('serviceURL уходит и в хост страницы, и в query', () => {
    const url = timetableUrl({ ...STATION_472, serviceURL: 'https://semey.infobus.kz' });

    expect(url.startsWith('https://semey.infobus.kz/timetable/?')).toBe(true);
    expect(url).toContain('serviceURL=https://semey.infobus.kz&');
  });

  it('срезает хвостовой слеш у serviceURL, чтобы не было //timetable', () => {
    const url = timetableUrl({ ...STATION_472, serviceURL: 'https://infobus.kz/' });

    expect(url).toBe(DOC_TIMETABLE_URL);
    expect(url).not.toContain('//timetable');
  });

  it('чистая функция: сети не трогает и ничего не бросает на пустом имени', () => {
    expect(timetableUrl({ ...STATION_472, stationName: '' })).toContain('&sn=');
  });
});

describe('getClosedRoads', () => {
  it('идёт на DRF-путь с format=json и фильтром city', async () => {
    const { fetch, calls } = captureFetch([textResponse(NGINX_404, 404, 'text/html')]);
    const core = new HttpCore({ fetch });

    await getClosedRoads(core, 6).catch(() => undefined);

    expect(calls).toHaveLength(1);
    expect(calls[0]?.url).toBe(
      'https://infobus.kz/closedroads/cr/api/v1/roads/?format=json&city=6',
    );
    expect(calls[0]?.init?.method).toBe('GET');
  });

  it('404 от nginx — InfobusApiError с HTML в body', async () => {
    const { fetch } = captureFetch([textResponse(NGINX_404, 404, 'text/html')]);
    const core = new HttpCore({ fetch });

    const error = (await getClosedRoads(core, 6).catch(
      (caught: unknown) => caught,
    )) as InfobusApiError;

    expect(error).toBeInstanceOf(InfobusApiError);
    expect(error).toBeInstanceOf(InfobusError);
    expect(error.status).toBe(404);
    expect(error.body).toBe(NGINX_404);
    expect(error.body).toContain('nginx/1.14.2');
  });

  it('ожившая форма остаётся DRF-пагинацией: results и next', async () => {
    const body = { results: [], next: 'http://infobus.kz/closedroads/cr/api/v1/roads/?page=2' };
    const { fetch } = captureFetch([jsonResponse(body)]);

    const page = await getClosedRoads(new HttpCore({ fetch }), 6);

    expect(page.results).toEqual([]);
    expect(page.next).toBe('http://infobus.kz/closedroads/cr/api/v1/roads/?page=2');
  });
});

describe('getTransportTypes', () => {
  it('идёт на transport-types без city', async () => {
    const { fetch, calls } = captureFetch([textResponse(NGINX_404, 404, 'text/html')]);

    await getTransportTypes(new HttpCore({ fetch })).catch(() => undefined);

    expect(calls[0]?.url).toBe(
      'https://infobus.kz/closedroads/cr/api/v1/transport-types/?format=json',
    );
    expect(calls[0]?.url).not.toContain('city=');
  });

  it('404 от nginx — InfobusApiError', async () => {
    const { fetch } = captureFetch([textResponse(NGINX_404, 404, 'text/html')]);

    await expect(getTransportTypes(new HttpCore({ fetch }))).rejects.toMatchObject({
      status: 404,
    });
  });

  it('конец списка — next: null', async () => {
    const { fetch } = captureFetch([jsonResponse({ results: [], next: null })]);

    const page = await getTransportTypes(new HttpCore({ fetch }));

    expect(page.next).toBeNull();
  });
});
