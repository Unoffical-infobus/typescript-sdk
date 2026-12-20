import { afterEach, describe, expect, it, vi } from 'vitest';

import { InfobusClient } from '../src';
import type { InfobusConfig } from '../src';
import { captureFetch, jsonResponse, textResponse } from './helpers/mockFetch';
import type { MockHandler } from './helpers/mockFetch';

/** Клиент на мок-транспорте: ответы по очереди, вызовы записываются. */
function makeClient(responses: readonly MockHandler[], config: InfobusConfig = {}) {
  const mock = captureFetch(responses);
  const client = new InfobusClient({ fetch: mock.fetch, ...config });
  return { client, calls: mock.calls };
}

const countries = [{ id: 1, code: 'KZ', name: 'Казахстан' }];

describe('InfobusClient: кэш выключен по умолчанию', () => {
  it('не вмешивается в вызовы и статистику', async () => {
    const { client, calls } = makeClient([jsonResponse(countries), jsonResponse(countries)]);

    await client.countries();
    await client.countries();

    expect(calls).toHaveLength(2);
    expect(client.cacheStats()).toEqual({ size: 0 });
    expect(() => client.clearCache()).not.toThrow();
  });

  it('cache: false — то же самое', async () => {
    const { client, calls } = makeClient([jsonResponse(countries), jsonResponse(countries)], {
      cache: false,
    });

    await client.countries();
    await client.countries();

    expect(calls).toHaveLength(2);
  });

  it('ругается на кривой ttlMs ещё в конструкторе', () => {
    const mock = captureFetch([]);

    expect(() => new InfobusClient({ fetch: mock.fetch, cache: { ttlMs: -1 } })).toThrow(TypeError);
    expect(() => new InfobusClient({ fetch: mock.fetch, cache: { maxEntries: 0 } })).toThrow(
      TypeError,
    );
  });
});

describe('InfobusClient: кэш включён', () => {
  it('повторный справочный вызов не ходит в сеть', async () => {
    const { client, calls } = makeClient([jsonResponse(countries)], { cache: {} });

    const first = await client.countries();
    const second = await client.countries();

    expect(calls).toHaveLength(1);
    expect(second).toBe(first);
    expect(client.cacheStats()).toEqual({ size: 1 });
  });

  it('кэширует текстовый бандл', async () => {
    const { client, calls } = makeClient([textResponse('greeting=Привет')], { cache: {} });

    await expect(client.messages()).resolves.toBe('greeting=Привет');
    await expect(client.messages('ru')).resolves.toBe('greeting=Привет');

    expect(calls).toHaveLength(1);
  });

  it('истечение TTL отправляет запрос снова', async () => {
    vi.useFakeTimers();
    try {
      vi.setSystemTime(0);
      const { client, calls } = makeClient([jsonResponse(countries), jsonResponse(countries)], {
        cache: { ttlMs: 1_000 },
      });

      await client.countries();

      vi.setSystemTime(999);
      await client.countries();
      expect(calls).toHaveLength(1);

      vi.setSystemTime(1_000);
      await client.countries();
      expect(calls).toHaveLength(2);
    } finally {
      vi.useRealTimers();
    }
  });

  it('lang различает ключи', async () => {
    const { client, calls } = makeClient([jsonResponse([]), jsonResponse([])], {
      cache: {},
      lang: 'ru',
    });

    await client.countries();
    await client.countries('kk');
    await client.countries();

    expect(calls).toHaveLength(2);
    expect(calls[0]?.url).toContain('lang=ru');
    expect(calls[1]?.url).toContain('lang=kk');
  });

  it('аргументы различают ключи', async () => {
    const { client, calls } = makeClient([jsonResponse([]), jsonResponse([])], { cache: {} });

    await client.cities(1);
    await client.cities(2);
    await client.cities(1);

    expect(calls).toHaveLength(2);
    expect(calls[0]?.url).toContain('/api/countries/1/cities');
    expect(calls[1]?.url).toContain('/api/countries/2/cities');
  });

  it('clearCache сбрасывает всё', async () => {
    const { client, calls } = makeClient([jsonResponse(countries), jsonResponse(countries)], {
      cache: {},
    });

    await client.countries();
    client.clearCache();
    expect(client.cacheStats()).toEqual({ size: 0 });

    await client.countries();
    expect(calls).toHaveLength(2);
  });

  it('ошибка не кэшируется', async () => {
    const { client, calls } = makeClient([jsonResponse({}, 500), jsonResponse(countries)], {
      cache: {},
    });

    await expect(client.countries()).rejects.toThrow();
    await expect(client.countries()).resolves.toEqual(countries);

    expect(calls).toHaveLength(2);
    expect(client.cacheStats()).toEqual({ size: 1 });
  });

  it('maxEntries из конфига ограничивает кэш', async () => {
    const { client, calls } = makeClient([jsonResponse([]), jsonResponse([]), jsonResponse([])], {
      cache: { maxEntries: 1 },
    });

    await client.routes(6);
    await client.routes(7);
    await client.routes(6);

    expect(calls).toHaveLength(3);
    expect(client.cacheStats()).toEqual({ size: 1 });
  });
});

describe('InfobusClient: что не кэшируется', () => {
  it('живые данные идут в сеть всегда, даже если их попросили в methods', async () => {
    const { client, calls } = makeClient([jsonResponse([]), jsonResponse([])], {
      cache: { methods: ['busses'] },
    });

    await client.busses(6, 15);
    await client.busses(6, 15);

    expect(calls).toHaveLength(2);
    expect(client.cacheStats()).toEqual({ size: 0 });
  });

  it('methods ограничивает набор справочников', async () => {
    const { client, calls } = makeClient([jsonResponse([]), jsonResponse([])], {
      cache: { methods: ['routes'] },
    });

    await client.routes(6);
    await client.routes(6);
    await client.countries();

    expect(calls).toHaveLength(2);
  });

  it('methods: [] выключает кэш по факту', async () => {
    const { client, calls } = makeClient([jsonResponse([]), jsonResponse([])], {
      cache: { methods: [] },
    });

    await client.countries();
    await client.countries();

    expect(calls).toHaveLength(2);
  });
});

afterEach(() => {
  vi.useRealTimers();
});
