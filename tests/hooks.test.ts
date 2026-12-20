import { describe, expect, it } from 'vitest';

import { HttpCore, InfobusApiError, InfobusClient, InfobusError, InfobusParseError } from '../src';
import type { ErrorHookInfo, RequestHookInfo, RequestHooks, ResponseHookInfo } from '../src';
import { captureFetch, jsonResponse, textResponse } from './helpers/mockFetch';
import type { MockCall, MockResponse } from './helpers/mockFetch';

/** Хуки, которые складывают события в массивы и запоминают их порядок. */
function recorder(): {
  hooks: RequestHooks;
  order: string[];
  requests: RequestHookInfo[];
  responses: ResponseHookInfo[];
  errors: ErrorHookInfo[];
} {
  const order: string[] = [];
  const requests: RequestHookInfo[] = [];
  const responses: ResponseHookInfo[] = [];
  const errors: ErrorHookInfo[] = [];

  return {
    order,
    requests,
    responses,
    errors,
    hooks: {
      onRequest: (info) => {
        order.push('request');
        requests.push(info);
      },
      onResponse: (info) => {
        order.push('response');
        responses.push(info);
      },
      onError: (info) => {
        order.push('error');
        errors.push(info);
      },
    },
  };
}

/** Транспорт, который висит, пока его не оборвёт таймаут. */
function hangingFetch(): (call: MockCall) => Promise<MockResponse> {
  return (call) =>
    new Promise<MockResponse>((_resolve, reject) => {
      call.init?.signal?.addEventListener('abort', () => reject(new Error('aborted')));
    });
}

describe('хуки: успешный ответ', () => {
  it('зовёт onRequest, потом onResponse, и отдаёт номера попытки и статус', async () => {
    const mock = captureFetch([jsonResponse([{ id: 1, code: 'KZ' }])]);
    const rec = recorder();
    const core = new HttpCore({ fetch: mock.fetch, hooks: rec.hooks });

    await expect(core.get('/countries')).resolves.toEqual([{ id: 1, code: 'KZ' }]);

    expect(rec.order).toEqual(['request', 'response']);
    expect(rec.requests[0]).toEqual({
      method: 'GET',
      url: 'https://infobus.kz/countries',
      attempt: 1,
    });
    expect(rec.responses[0]).toMatchObject({
      method: 'GET',
      url: 'https://infobus.kz/countries',
      attempt: 1,
      status: 200,
      cached: false,
    });
    expect(typeof rec.responses[0]?.durationMs).toBe('number');
    expect(rec.errors).toEqual([]);
  });

  it('на не-2xx зовёт onResponse со статусом и не зовёт onError', async () => {
    const mock = captureFetch([textResponse('404 page not found', 404)]);
    const rec = recorder();
    const core = new HttpCore({ fetch: mock.fetch, hooks: rec.hooks });

    await expect(core.get('/cities/999999')).rejects.toBeInstanceOf(InfobusApiError);

    expect(rec.order).toEqual(['request', 'response']);
    expect(rec.responses[0]).toMatchObject({ status: 404, cached: false });
    expect(rec.errors).toEqual([]);
  });

  it('POST проходит через те же хуки', async () => {
    const mock = captureFetch([jsonResponse({})]);
    const rec = recorder();
    const core = new HttpCore({ fetch: mock.fetch, hooks: rec.hooks });

    await core.postForm('/statistic/add', { cid: 6 });

    expect(rec.order).toEqual(['request', 'response']);
    expect(rec.requests[0]).toMatchObject({ method: 'POST', attempt: 1 });
    expect(rec.responses[0]).toMatchObject({ method: 'POST', status: 200, cached: false });
  });
});

describe('хуки: ошибки', () => {
  it('обрыв сети — onError с той ошибкой, которая вылетает вызывающему', async () => {
    const mock = captureFetch([new Error('ECONNRESET')]);
    const rec = recorder();
    const core = new HttpCore({ fetch: mock.fetch, hooks: rec.hooks });

    const error = await core.get('/countries').catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(InfobusError);
    expect(rec.order).toEqual(['request', 'error']);
    expect(rec.errors[0]?.error).toBe(error);
    expect(rec.errors[0]).toMatchObject({
      method: 'GET',
      url: 'https://infobus.kz/countries',
      attempt: 1,
    });
    expect(typeof rec.errors[0]?.durationMs).toBe('number');
    expect(rec.responses).toEqual([]);
  });

  it('таймаут — onError с InfobusApiError и status 0', async () => {
    const mock = captureFetch([hangingFetch()]);
    const rec = recorder();
    const core = new HttpCore({ fetch: mock.fetch, timeoutMs: 5, hooks: rec.hooks });

    const error = await core.get('/countries').catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(InfobusApiError);
    expect((error as InfobusApiError).status).toBe(0);
    expect(rec.order).toEqual(['request', 'error']);
    expect(rec.errors[0]?.error).toBe(error);
  });

  it('битый JSON — сначала onResponse, потом onError с InfobusParseError', async () => {
    const mock = captureFetch([textResponse('not json')]);
    const rec = recorder();
    const core = new HttpCore({ fetch: mock.fetch, hooks: rec.hooks });

    const error = await core.get('/countries').catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(InfobusParseError);
    expect(rec.order).toEqual(['request', 'response', 'error']);
    expect(rec.responses[0]?.status).toBe(200);
    expect(rec.errors[0]?.error).toBe(error);
  });
});

describe('хуки: повторы', () => {
  const retry = { retries: 2, jitter: 'none' as const, baseDelayMs: 1, sleep: async () => {} };

  it('каждая попытка — свой onRequest и свой onResponse с растущим attempt', async () => {
    const mock = captureFetch([
      textResponse('gateway', 503),
      textResponse('gateway', 503),
      jsonResponse([]),
    ]);
    const rec = recorder();
    const core = new HttpCore({ fetch: mock.fetch, retry, hooks: rec.hooks });

    await expect(core.get('/cities/6/routes')).resolves.toEqual([]);

    expect(rec.order).toEqual([
      'request',
      'response',
      'request',
      'response',
      'request',
      'response',
    ]);
    expect(rec.requests.map((info) => info.attempt)).toEqual([1, 2, 3]);
    expect(rec.responses.map((info) => info.attempt)).toEqual([1, 2, 3]);
    expect(rec.responses.map((info) => info.status)).toEqual([503, 503, 200]);
    expect(rec.errors).toEqual([]);
  });

  it('неудачная попытка тоже видна: onError, затем повтор', async () => {
    const mock = captureFetch([new Error('ECONNRESET'), jsonResponse([])]);
    const rec = recorder();
    const core = new HttpCore({
      fetch: mock.fetch,
      retry: { ...retry, retries: 1 },
      hooks: rec.hooks,
    });

    await expect(core.get('/cities/6/routes')).resolves.toEqual([]);

    expect(rec.order).toEqual(['request', 'error', 'request', 'response']);
    expect(rec.requests.map((info) => info.attempt)).toEqual([1, 2]);
    expect(rec.errors.map((info) => info.attempt)).toEqual([1]);
    expect(rec.responses.map((info) => info.attempt)).toEqual([2]);
  });
});

describe('хуки: попадание в кэш', () => {
  it('второй вызов отдаёт onResponse с cached: true, durationMs 0 и без onRequest', async () => {
    const mock = captureFetch([jsonResponse([])]);
    const rec = recorder();
    const client = new InfobusClient({
      fetch: mock.fetch,
      cache: { ttlMs: 60_000 },
      hooks: rec.hooks,
    });

    await client.routes(6);
    await client.routes(6);

    expect(mock.calls).toHaveLength(1);
    expect(rec.order).toEqual(['request', 'response', 'response']);
    expect(rec.responses[0]).toMatchObject({
      url: 'https://infobus.kz/cities/6/routes?lang=ru',
      attempt: 1,
      status: 200,
      cached: false,
    });
    expect(rec.responses[1]).toMatchObject({
      method: 'GET',
      url: 'https://infobus.kz/cities/6/routes?lang=ru',
      attempt: 1,
      status: 200,
      durationMs: 0,
      cached: true,
    });
    expect(rec.errors).toEqual([]);
  });
});

describe('хуки: падение внутри хука', () => {
  it('исключение в хуке не ломает запрос', async () => {
    const mock = captureFetch([jsonResponse({ id: 6 })]);
    const core = new HttpCore({
      fetch: mock.fetch,
      hooks: {
        onRequest: () => {
          throw new Error('logger is down');
        },
        onResponse: () => {
          throw new Error('logger is down');
        },
      },
    });

    await expect(core.get('/cities/6')).resolves.toEqual({ id: 6 });
  });

  it('исключение в onError не подменяет исходную ошибку', async () => {
    const mock = captureFetch([new Error('ECONNRESET')]);
    const core = new HttpCore({
      fetch: mock.fetch,
      hooks: {
        onError: () => {
          throw new Error('logger is down');
        },
      },
    });

    const error = await core.get('/countries').catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(InfobusError);
    expect((error as Error).message).toBe('Network request to https://infobus.kz/countries failed');
  });

  it('асинхронный хук не ждут, а его отказ не всплывает наверх', async () => {
    const mock = captureFetch([jsonResponse({ id: 6 })]);
    let called = false;
    const core = new HttpCore({
      fetch: mock.fetch,
      hooks: {
        onRequest: async () => {
          called = true;
          throw new Error('async hook');
        },
      },
    });

    await expect(core.get('/cities/6')).resolves.toEqual({ id: 6 });
    expect(called).toBe(true);
  });
});
