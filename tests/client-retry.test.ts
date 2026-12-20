import { describe, expect, it } from 'vitest';

import { InfobusClient } from '../src';
import type { InfobusConfig, RetryConfig } from '../src';
import { captureFetch, jsonResponse, textResponse } from './helpers/mockFetch';
import type { MockCall, MockHandler, MockResponse } from './helpers/mockFetch';

/** Ответ с дополнительными заголовками поверх готового мока. */
function withHeaders(response: MockResponse, headers: Record<string, string>): MockResponse {
  return {
    ...response,
    headers: {
      get: (name) => headers[name.toLowerCase()] ?? null,
    },
  };
}

interface Harness {
  client: InfobusClient;
  calls: MockCall[];
  delays: number[];
}

/**
 * Клиент на мок-транспорте.
 *
 * Политика повторов по умолчанию собирается без реальных пауз: `sleep`
 * складывает задержки в `delays`, `random` детерминирован. Тест, которому нужно
 * другое, переопределяет поля через `retry`.
 */
function makeClient(
  responses: readonly MockHandler[],
  options: { retry?: RetryConfig | false; config?: InfobusConfig } = {},
): Harness {
  const mock = captureFetch(responses);
  const delays: number[] = [];
  const { retry } = options;
  const policy: RetryConfig | false | undefined =
    retry === undefined
      ? undefined
      : retry === false
        ? false
        : {
            random: () => 0,
            sleep: async (ms) => {
              delays.push(ms);
            },
            ...retry,
          };

  const client = new InfobusClient({
    fetch: mock.fetch,
    ...options.config,
    ...(policy === undefined ? {} : { retry: policy }),
  });

  return { client, calls: mock.calls, delays };
}

const countries = [{ id: 1, code: 'KZ', name: 'Казахстан' }];

describe('InfobusClient: повторы выключены по умолчанию', () => {
  it('503 не повторяется без retry в конфиге', async () => {
    const { client, calls } = makeClient([jsonResponse({}, 503), jsonResponse(countries)]);

    await expect(client.countries()).rejects.toThrow();
    expect(calls).toHaveLength(1);
  });

  it('retry: false — то же самое', async () => {
    const { client, calls } = makeClient([jsonResponse({}, 503), jsonResponse(countries)], {
      retry: false,
    });

    await expect(client.countries()).rejects.toThrow();
    expect(calls).toHaveLength(1);
  });

  it('retry: {} без retries не включает повторы', async () => {
    const { client, calls } = makeClient([jsonResponse({}, 503), jsonResponse(countries)], {
      retry: {},
    });

    await expect(client.countries()).rejects.toThrow();
    expect(calls).toHaveLength(1);
  });

  it('кривые настройки ругаются в конструкторе', () => {
    const mock = captureFetch([]);

    expect(() => new InfobusClient({ fetch: mock.fetch, retry: { retries: -1 } })).toThrow(
      TypeError,
    );
    expect(
      () => new InfobusClient({ fetch: mock.fetch, retry: { jitter: 'wat' as never } }),
    ).toThrow(TypeError);
  });
});

describe('InfobusClient: повторы GET', () => {
  it('503 со второй попытки отдаёт данные', async () => {
    const { client, calls, delays } = makeClient([jsonResponse({}, 503), jsonResponse(countries)], {
      retry: { retries: 2, jitter: 'none' },
    });

    await expect(client.countries()).resolves.toEqual(countries);
    expect(calls).toHaveLength(2);
    expect(calls[1]?.init?.method).toBe('GET');
    expect(delays).toEqual([200]);
  });

  it('404 не повторяется', async () => {
    const { client, calls, delays } = makeClient([jsonResponse({}, 404), jsonResponse(countries)], {
      retry: { retries: 2 },
    });

    await expect(client.city(999)).rejects.toThrow();
    expect(calls).toHaveLength(1);
    expect(delays).toEqual([]);
  });

  it('429 учитывает Retry-After', async () => {
    const { client, calls, delays } = makeClient(
      [withHeaders(jsonResponse({}, 429), { 'retry-after': '2' }), jsonResponse(countries)],
      { retry: { retries: 2, jitter: 'none' } },
    );

    await expect(client.countries()).resolves.toEqual(countries);
    expect(calls).toHaveLength(2);
    expect(delays).toEqual([2_000]);
  });

  it('Retry-After больше maxDelayMs обрезается', async () => {
    const { client, delays } = makeClient(
      [withHeaders(jsonResponse({}, 503), { 'retry-after': '30' }), jsonResponse(countries)],
      { retry: { retries: 1, maxDelayMs: 1_000 } },
    );

    await expect(client.countries()).resolves.toEqual(countries);
    expect(delays).toEqual([1_000]);
  });

  it('исчерпание попыток отдаёт ошибку и считает вызовы', async () => {
    const { client, calls, delays } = makeClient(
      [jsonResponse({}, 503), jsonResponse({}, 502), jsonResponse({}, 500)],
      { retry: { retries: 2, jitter: 'none' } },
    );

    await expect(client.countries()).rejects.toMatchObject({ status: 500 });
    expect(calls).toHaveLength(3);
    expect(delays).toEqual([200, 400]);
  });

  it('getText повторяется по той же политике', async () => {
    const { client, calls } = makeClient([textResponse('', 500), textResponse('greeting=Привет')], {
      retry: { retries: 1 },
    });

    await expect(client.messages()).resolves.toBe('greeting=Привет');
    expect(calls).toHaveLength(2);
  });

  it('обрыв сети повторяется', async () => {
    const { client, calls } = makeClient([new Error('socket hang up'), jsonResponse(countries)], {
      retry: { retries: 1, jitter: 'none' },
    });

    await expect(client.countries()).resolves.toEqual(countries);
    expect(calls).toHaveLength(2);
  });

  it('отмена во время паузы прекращает повторы', async () => {
    const controller = new AbortController();
    const { client, calls } = makeClient([jsonResponse({}, 503), jsonResponse(countries)], {
      retry: {
        retries: 3,
        signal: controller.signal,
        sleep: async () => {
          controller.abort();
        },
      },
    });

    await expect(client.countries()).rejects.toThrow();
    expect(calls).toHaveLength(1);
  });
});

describe('InfobusClient: POST не повторяется', () => {
  it('503 на статистике не повторяется даже с retry', async () => {
    const { client, calls, delays } = makeClient([jsonResponse({}, 503)], {
      retry: { retries: 3 },
    });

    await expect(
      client.sendRouteView({ cid: 6, rid: 15, rn: '1 - Тест', t: 'web' }),
    ).rejects.toThrow();
    expect(calls).toHaveLength(1);
    expect(calls[0]?.init?.method).toBe('POST');
    expect(delays).toEqual([]);
  });
});

describe('InfobusClient: ретраи и кэш', () => {
  it('кэшируется только успешный ответ, повторы идут внутри загрузки', async () => {
    const { client, calls } = makeClient([jsonResponse({}, 503), jsonResponse(countries)], {
      retry: { retries: 2, jitter: 'none' },
      config: { cache: {} },
    });

    await expect(client.countries()).resolves.toEqual(countries);
    await expect(client.countries()).resolves.toEqual(countries);

    expect(calls).toHaveLength(2);
    expect(client.cacheStats()).toEqual({ size: 1 });
  });

  it('исчерпанные повторы ничего не кэшируют', async () => {
    const { client, calls } = makeClient([jsonResponse({}, 503), jsonResponse({}, 503)], {
      retry: { retries: 1 },
      config: { cache: {} },
    });

    await expect(client.countries()).rejects.toThrow();
    expect(client.cacheStats()).toEqual({ size: 0 });
    expect(calls).toHaveLength(2);
  });
});
