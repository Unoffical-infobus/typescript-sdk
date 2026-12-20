import { describe, expect, it } from 'vitest';

import {
  HttpCore,
  InfobusApiError,
  InfobusError,
  InfobusParseError,
  type FetchLike,
} from '../src/index';
import { captureFetch, jsonResponse, textResponse } from './helpers/mockFetch';

/** Тела ошибок — дословные ответы сервера, снятые 2026-12-20. */
const GO_PARSE_400 =
  '{"code":400,"error":"strconv.ParseInt: parsing \\"abc\\": invalid syntax"}';
const GO_PARSE_500 =
  '{"code":500,"error":"strconv.ParseInt: parsing \\"abc\\": invalid syntax"}';
const GO_VALIDATOR_400 =
  '{"code":400,"error":"Key: \'BetweenPointsOptions.SourceLat\' Error:Field validation for \'SourceLat\' failed on the \'required\' tag\\nKey: \'BetweenPointsOptions.SourceLng\' Error:Field validation for \'SourceLng\' failed on the \'required\' tag\\nKey: \'BetweenPointsOptions.TargetLat\' Error:Field validation for \'TargetLat\' failed on the \'required\' tag\\nKey: \'BetweenPointsOptions.TargetLng\' Error:Field validation for \'TargetLng\' failed on the \'required\' tag"}';

function coreWith(fetch: FetchLike, timeoutMs = 15_000): HttpCore {
  return new HttpCore({ fetch, timeoutMs });
}

describe('HttpCore config', () => {
  it('ставит дефолты из контракта', () => {
    const core = new HttpCore();

    expect(core.config.baseUrl).toBe('https://infobus.kz');
    expect(core.config.timeoutMs).toBe(15_000);
    expect(core.config.lang).toBe('ru');
    expect(typeof core.config.fetch).toBe('function');
  });

  it('режет хвостовой слеш у baseUrl и принимает свои настройки', () => {
    const core = new HttpCore({ baseUrl: 'https://example.test/api/', lang: 'kk', timeoutMs: 0 });

    expect(core.config.baseUrl).toBe('https://example.test/api');
    expect(core.config.lang).toBe('kk');
    expect(core.config.timeoutMs).toBe(0);
  });

  it('ругается на кривой baseUrl, язык и таймаут', () => {
    expect(() => new HttpCore({ baseUrl: 'infobus.kz' })).toThrow(TypeError);
    expect(() => new HttpCore({ baseUrl: 'ftp://infobus.kz' })).toThrow(TypeError);
    expect(() => new HttpCore({ lang: 'de' as never })).toThrow(TypeError);
    expect(() => new HttpCore({ timeoutMs: -1 })).toThrow(TypeError);
  });
});

describe('HttpCore#url', () => {
  const core = new HttpCore();

  it('склеивает базу и путь, слеш в пути необязателен', () => {
    expect(core.url('/countries')).toBe('https://infobus.kz/countries');
    expect(core.url('countries')).toBe('https://infobus.kz/countries');
    expect(core.url('/cities/6/routes/15/busses')).toBe(
      'https://infobus.kz/cities/6/routes/15/busses',
    );
  });

  it('кодирует query через URLSearchParams и порядок сохраняет', () => {
    expect(core.url('/cities/6/routes', { lang: 'ru' })).toBe(
      'https://infobus.kz/cities/6/routes?lang=ru',
    );
    expect(
      core.url('/cities/6/pathsbwpoints', {
        sourceLat: 50.41237,
        sourceLng: 80.23533,
        targetLat: 50.45352,
        targetLng: 80.26233,
      }),
    ).toBe(
      'https://infobus.kz/cities/6/pathsbwpoints?sourceLat=50.41237&sourceLng=80.23533&targetLat=50.45352&targetLng=80.26233',
    );
  });

  it('пропускает undefined и не теряет false', () => {
    expect(core.url('/cities/6/stations/472/routesatstation', { lang: undefined })).toBe(
      'https://infobus.kz/cities/6/stations/472/routesatstation',
    );
    expect(core.url('/timetable/', { sdf: false })).toBe('https://infobus.kz/timetable/?sdf=false');
  });

  it('кодирует кириллицу и скобки — пробел становится плюсом', () => {
    // важно для модулей: URLSearchParams кодирует пробел как '+',
    // а ссылка на табло требует %20 — там кодирование своё
    expect(core.url('/timetable/', { sn: 'Мясокомбинат (3)' })).toBe(
      'https://infobus.kz/timetable/?sn=%D0%9C%D1%8F%D1%81%D0%BE%D0%BA%D0%BE%D0%BC%D0%B1%D0%B8%D0%BD%D0%B0%D1%82+%283%29',
    );
  });
});

describe('HttpCore#get', () => {
  it('делает GET, шлёт accept и возвращает разобранный JSON', async () => {
    const { fetch, calls } = captureFetch([jsonResponse(45)]);
    const core = coreWith(fetch);

    await expect(core.get<number>('/cities/6/routeamount')).resolves.toBe(45);

    expect(calls).toHaveLength(1);
    const call = calls[0]!;
    expect(call.url).toBe('https://infobus.kz/cities/6/routeamount');
    expect(call.init?.method).toBe('GET');
    expect(call.init?.headers).toEqual({ accept: 'application/json' });
    expect(call.init?.signal).toBeInstanceOf(AbortSignal);
  });

  it('отдаёт null как null, а не как ошибку', async () => {
    const { fetch } = captureFetch([jsonResponse(null)]);
    await expect(coreWith(fetch).get('/cities/6/stations/999999/routesatstation')).resolves.toBeNull();
  });

  it('кидает InfobusParseError, если тело не JSON', async () => {
    const { fetch } = captureFetch([textResponse('<html>oops</html>')]);
    const promise = coreWith(fetch).get('/countries');

    await expect(promise).rejects.toBeInstanceOf(InfobusParseError);
    await expect(promise).rejects.not.toBeInstanceOf(InfobusApiError);
  });

  it('кидает InfobusError, если транспорт упал', async () => {
    const { fetch } = captureFetch([new Error('ECONNRESET')]);
    const promise = coreWith(fetch).get('/countries');

    await expect(promise).rejects.toBeInstanceOf(InfobusError);
    await expect(promise).rejects.not.toBeInstanceOf(InfobusApiError);
    await expect(promise).rejects.toThrow('Network request to https://infobus.kz/countries failed');
  });
});

describe('маппинг ошибок', () => {
  it('400 от Go: code и detail из тела', async () => {
    const { fetch } = captureFetch([textResponse(GO_PARSE_400, 400)]);
    const error = await coreWith(fetch)
      .get('/cities/abc')
      .catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(InfobusApiError);
    const api = error as InfobusApiError;
    expect(api.status).toBe(400);
    expect(api.code).toBe(400);
    expect(api.detail).toBe('strconv.ParseInt: parsing "abc": invalid syntax');
    expect(api.body).toBe(GO_PARSE_400);
    expect(api.url).toBe('https://infobus.kz/cities/abc');
  });

  it('500 на нечисловой id: статус и код 500', async () => {
    const { fetch } = captureFetch([textResponse(GO_PARSE_500, 500)]);
    const error = (await coreWith(fetch)
      .get('/cities/abc/routes')
      .catch((caught: unknown) => caught)) as InfobusApiError;

    expect(error).toBeInstanceOf(InfobusApiError);
    expect(error.status).toBe(500);
    expect(error.code).toBe(500);
    expect(error.detail).toContain('strconv.ParseInt');
  });

  it('404 с телом {}: код и detail пустые, сырое тело сохранено', async () => {
    const { fetch } = captureFetch([textResponse('{}', 404)]);
    const error = (await coreWith(fetch)
      .get('/cities/999')
      .catch((caught: unknown) => caught)) as InfobusApiError;

    expect(error).toBeInstanceOf(InfobusApiError);
    expect(error.status).toBe(404);
    expect(error.code).toBeUndefined();
    expect(error.detail).toBeUndefined();
    expect(error.body).toBe('{}');
  });

  it('404 page not found: detail — обрезанный текст', async () => {
    const { fetch } = captureFetch([textResponse('404 page not found', 404)]);
    const error = (await coreWith(fetch)
      .get('/cities/16/routes/43')
      .catch((caught: unknown) => caught)) as InfobusApiError;

    expect(error.status).toBe(404);
    expect(error.detail).toBe('404 page not found');
  });

  it('400 от валидатора: detail сохраняет переводы строк', async () => {
    const { fetch } = captureFetch([textResponse(GO_VALIDATOR_400, 400)]);
    const error = (await coreWith(fetch)
      .get('/cities/6/pathsbwpoints')
      .catch((caught: unknown) => caught)) as InfobusApiError;

    expect(error.status).toBe(400);
    expect(error.detail).toContain("Field validation for 'SourceLat' failed");
    expect(error.detail).toContain('\n');
    expect(error.body).toBe(GO_VALIDATOR_400);
  });

  it('HTML от nginx: detail обрезается до 200 символов', async () => {
    const html = `<html><head><title>404 Not Found</title></head><body><h1>404 Not Found</h1>${'x'.repeat(
      400,
    )}</body></html>`;
    const { fetch } = captureFetch([textResponse(html, 404)]);
    const error = (await coreWith(fetch)
      .get('/health')
      .catch((caught: unknown) => caught)) as InfobusApiError;

    expect(error.detail).toHaveLength(201); // 200 символов + многоточие
    expect(error.detail?.endsWith('…')).toBe(true);
    expect(error.body).toBe(html);
  });

  it('пустое тело: body пустой, detail нет', async () => {
    const { fetch } = captureFetch([textResponse('', 502)]);
    const error = (await coreWith(fetch)
      .get('/countries')
      .catch((caught: unknown) => caught)) as InfobusApiError;

    expect(error.status).toBe(502);
    expect(error.detail).toBeUndefined();
    expect(error.body).toBe('');
  });

  it('сообщение ошибки содержит статус и URL', async () => {
    const { fetch } = captureFetch([textResponse('{}', 404)]);
    const error = (await coreWith(fetch)
      .get('/cities/999')
      .catch((caught: unknown) => caught)) as InfobusApiError;

    expect(error.message).toContain('HTTP 404');
    expect(error.message).toContain('https://infobus.kz/cities/999');
    expect(error.name).toBe('InfobusApiError');
  });
});

describe('таймаут', () => {
  it('обрывает запрос и отдаёт InfobusApiError со status 0', async () => {
    const { fetch } = captureFetch([
      (call) =>
        new Promise<never>((_resolve, reject) => {
          call.init?.signal?.addEventListener('abort', () => reject(new Error('aborted')));
        }),
    ]);
    const core = coreWith(fetch, 5);
    const error = (await core.get('/cities').catch((caught: unknown) => caught)) as InfobusApiError;

    expect(error).toBeInstanceOf(InfobusApiError);
    expect(error.status).toBe(0);
    expect(error.detail).toBe('Request timed out after 5 ms');
    expect(error.url).toBe('https://infobus.kz/cities');
  });

  it('timeoutMs: 0 отключает таймаут — сигнал не абортится', async () => {
    let aborted = false;
    const { fetch } = captureFetch([
      (call) => {
        call.init?.signal?.addEventListener('abort', () => {
          aborted = true;
        });
        return jsonResponse([]);
      },
    ]);

    await expect(coreWith(fetch, 0).get('/cities')).resolves.toEqual([]);
    expect(aborted).toBe(false);
  });
});

describe('HttpCore#postForm', () => {
  it('шлёт form-urlencoded и разбирает пустой объект молча', async () => {
    const { fetch, calls } = captureFetch([textResponse('{}')]);

    await expect(
      coreWith(fetch).postForm('/statistic/add', {
        cid: 6,
        rid: 15,
        rn: '1 - Мясокомбинат - ТЛЦ Северный',
        t: 'web',
      }),
    ).resolves.toBeUndefined();

    const call = calls[0]!;
    expect(call.url).toBe('https://infobus.kz/statistic/add');
    expect(call.init?.method).toBe('POST');
    expect(call.init?.headers?.['content-type']).toBe(
      'application/x-www-form-urlencoded; charset=UTF-8',
    );
    expect(call.init?.body).toBe(
      'cid=6&rid=15&rn=1+-+%D0%9C%D1%8F%D1%81%D0%BE%D0%BA%D0%BE%D0%BC%D0%B1%D0%B8%D0%BD%D0%B0%D1%82+-+%D0%A2%D0%9B%D0%A6+%D0%A1%D0%B5%D0%B2%D0%B5%D1%80%D0%BD%D1%8B%D0%B9&t=web',
    );
  });

  it('пропускает undefined в теле', async () => {
    const { fetch, calls } = captureFetch([textResponse('{}')]);

    await coreWith(fetch).postForm('/statistic/add', { cid: 6, rid: undefined, t: 'web' });

    expect(calls[0]?.init?.body).toBe('cid=6&t=web');
  });

  it('поднимает InfobusApiError на не-2xx', async () => {
    const { fetch } = captureFetch([textResponse('404 page not found', 404)]);

    await expect(coreWith(fetch).postForm('/statistic/add', { cid: 6 })).rejects.toBeInstanceOf(
      InfobusApiError,
    );
  });
});
