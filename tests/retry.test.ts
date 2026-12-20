import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  createRetryPolicy,
  DEFAULT_RETRY_STATUSES,
  InfobusApiError,
  InfobusError,
  InfobusParseError,
  withRetry,
} from '../src';
import type { RetryJitter } from '../src';

/** Ошибка сервера с нужным статусом; `retryAfter` — сырой заголовок. */
function apiError(status: number, retryAfter?: string): InfobusApiError {
  return new InfobusApiError({
    status,
    url: 'https://infobus.kz/cities/6/routes',
    body: '',
    retryAfter,
  });
}

/** Политика без реальных пауз: собранные задержки складываются в массив. */
function fakePolicy(options: Parameters<typeof createRetryPolicy>[0] = {}) {
  const delays: number[] = [];
  const policy = createRetryPolicy({
    jitter: 'none',
    sleep: async (ms) => {
      delays.push(ms);
    },
    ...options,
  });
  return { policy, delays };
}

describe('createRetryPolicy: дефолты и валидация', () => {
  it('по умолчанию повтор выключен', () => {
    const policy = createRetryPolicy();

    expect(policy.retries).toBe(0);
    expect(policy.baseDelayMs).toBe(200);
    expect(policy.maxDelayMs).toBe(5_000);
    expect(policy.factor).toBe(2);
    expect(policy.jitter).toBe('equal');
  });

  it('перечисляет статусы, которые повторяются', () => {
    expect([...DEFAULT_RETRY_STATUSES]).toEqual([0, 429, 500, 502, 503, 504]);
  });

  it('ругается на кривые настройки', () => {
    expect(() => createRetryPolicy({ retries: -1 })).toThrow(TypeError);
    expect(() => createRetryPolicy({ retries: 1.5 })).toThrow(TypeError);
    expect(() => createRetryPolicy({ baseDelayMs: -1 })).toThrow(TypeError);
    expect(() => createRetryPolicy({ baseDelayMs: Infinity })).toThrow(TypeError);
    expect(() => createRetryPolicy({ maxDelayMs: -1 })).toThrow(TypeError);
    expect(() => createRetryPolicy({ factor: 0.5 })).toThrow(TypeError);
    expect(() => createRetryPolicy({ jitter: 'wat' as RetryJitter })).toThrow(TypeError);
  });
});

describe('createRetryPolicy: run', () => {
  it('retries: 0 — одна попытка, паузы нет', async () => {
    const { policy, delays } = fakePolicy();
    let attempts = 0;

    await expect(
      policy.run(async () => {
        attempts += 1;
        throw apiError(503);
      }),
    ).rejects.toThrow(InfobusApiError);

    expect(attempts).toBe(1);
    expect(delays).toEqual([]);
  });

  it('успех со второй попытки', async () => {
    const { policy, delays } = fakePolicy({ retries: 2 });
    let attempts = 0;

    const value = await policy.run(async () => {
      attempts += 1;
      if (attempts === 1) {
        throw apiError(503);
      }
      return 'ok';
    });

    expect(value).toBe('ok');
    expect(attempts).toBe(2);
    expect(delays).toEqual([200]);
  });

  it('исчерпание попыток отдаёт последнюю ошибку', async () => {
    const { policy, delays } = fakePolicy({ retries: 2 });
    let attempts = 0;

    await expect(
      policy.run(async () => {
        attempts += 1;
        throw apiError(503);
      }),
    ).rejects.toThrow(InfobusApiError);

    expect(attempts).toBe(3);
    expect(delays).toEqual([200, 400]);
  });

  it('не повторяет то, что решать не повтором', async () => {
    const { policy } = fakePolicy({ retries: 3 });

    await expect(
      policy.run(async () => {
        throw apiError(404);
      }),
    ).rejects.toThrow(InfobusApiError);
    await expect(
      policy.run(async () => {
        throw new InfobusParseError('not json');
      }),
    ).rejects.toThrow(InfobusParseError);
    await expect(
      policy.run(async () => {
        throw new Error('boom');
      }),
    ).rejects.toThrow('boom');
  });

  it('свой shouldRetry получает ошибку и номер попытки', async () => {
    const seen: number[] = [];
    const { policy } = fakePolicy({
      retries: 2,
      shouldRetry: (_error, attempt) => {
        seen.push(attempt);
        return attempt === 1;
      },
    });
    let attempts = 0;

    await expect(
      policy.run(async () => {
        attempts += 1;
        throw apiError(400);
      }),
    ).rejects.toThrow(InfobusApiError);

    expect(seen).toEqual([1, 2]);
    expect(attempts).toBe(2);
  });
});

describe('createRetryPolicy: shouldRetry по умолчанию', () => {
  const policy = createRetryPolicy();

  it('повторяет 429, 5xx и status 0', () => {
    for (const status of [0, 429, 500, 502, 503, 504]) {
      expect(policy.shouldRetry(apiError(status), 1)).toBe(true);
    }
  });

  it('не повторяет 4xx, которые повтор не исправит', () => {
    for (const status of [400, 401, 403, 404]) {
      expect(policy.shouldRetry(apiError(status), 1)).toBe(false);
    }
  });

  it('не повторяет битый JSON', () => {
    expect(policy.shouldRetry(new InfobusParseError('not json'), 1)).toBe(false);
  });

  it('повторяет обрыв сети, но не чужие ошибки и не отмену', () => {
    expect(policy.shouldRetry(new InfobusError('socket hang up'), 1)).toBe(true);
    expect(policy.shouldRetry(new Error('boom'), 1)).toBe(false);
    expect(policy.shouldRetry('строка', 1)).toBe(false);
  });
});

describe('createRetryPolicy: задержки', () => {
  it('экспоненциальные и с потолком', () => {
    const { policy } = fakePolicy({ retries: 10, baseDelayMs: 200, factor: 2 });

    expect(policy.delayFor(apiError(503), 1)).toBe(200);
    expect(policy.delayFor(apiError(503), 2)).toBe(400);
    expect(policy.delayFor(apiError(503), 3)).toBe(800);
    expect(policy.delayFor(apiError(503), 6)).toBe(5_000);
    expect(policy.delayFor(apiError(503), 40)).toBe(5_000);
  });

  it('свой factor', () => {
    const { policy } = fakePolicy({ baseDelayMs: 100, factor: 3, maxDelayMs: 10_000 });

    expect(policy.delayFor(apiError(503), 1)).toBe(100);
    expect(policy.delayFor(apiError(503), 2)).toBe(300);
    expect(policy.delayFor(apiError(503), 3)).toBe(900);
  });

  it('jitter equal держится в [половина, потолок]', () => {
    const low = createRetryPolicy({ baseDelayMs: 200, jitter: 'equal', random: () => 0 });
    const high = createRetryPolicy({ baseDelayMs: 200, jitter: 'equal', random: () => 1 });

    expect(low.delayFor(apiError(503), 1)).toBe(100);
    expect(high.delayFor(apiError(503), 1)).toBe(200);
  });

  it('jitter full разбрасывает от нуля до потолка', () => {
    const low = createRetryPolicy({ baseDelayMs: 200, jitter: 'full', random: () => 0 });
    const high = createRetryPolicy({ baseDelayMs: 200, jitter: 'full', random: () => 1 });

    expect(low.delayFor(apiError(503), 1)).toBe(0);
    expect(high.delayFor(apiError(503), 1)).toBe(200);
  });

  it('jitter none игнорирует случайность', () => {
    const policy = createRetryPolicy({ baseDelayMs: 200, jitter: 'none', random: () => 0.99 });

    expect(policy.delayFor(apiError(503), 3)).toBe(800);
  });

  it('Retry-After в секундах перебивает backoff', () => {
    const { policy } = fakePolicy({ baseDelayMs: 200 });

    expect(policy.delayFor(apiError(429, '2'), 1)).toBe(2_000);
    expect(policy.delayFor(apiError(429, '0'), 1)).toBe(0);
  });

  it('Retry-After обрезается потолком maxDelayMs', () => {
    const { policy } = fakePolicy({ baseDelayMs: 200, maxDelayMs: 1_000 });

    expect(policy.delayFor(apiError(429, '30'), 1)).toBe(1_000);
  });

  it('Retry-After как HTTP-дата считается от инжектированных часов', () => {
    const now = () => Date.parse('2026-12-20T00:00:00Z');
    const policy = createRetryPolicy({
      baseDelayMs: 200,
      maxDelayMs: 10_000,
      now,
      jitter: 'none',
    });

    expect(policy.delayFor(apiError(503, 'Sun, 20 Dec 2026 00:00:03 GMT'), 1)).toBe(3_000);
  });

  it('мусор в Retry-After не ломает backoff', () => {
    const { policy } = fakePolicy({ baseDelayMs: 200 });

    expect(policy.delayFor(apiError(503, 'soon'), 2)).toBe(400);
    expect(policy.delayFor(apiError(503, ''), 1)).toBe(200);
  });

  it('Retry-After учитывается только у ошибки API', () => {
    const { policy } = fakePolicy({ baseDelayMs: 200 });

    expect(policy.delayFor(new InfobusError('socket hang up'), 1)).toBe(200);
  });
});

describe('createRetryPolicy: отмена', () => {
  it('аборченный сигнал выключает повторы до первого запроса', async () => {
    const controller = new AbortController();
    controller.abort();
    const { policy, delays } = fakePolicy({ retries: 3, signal: controller.signal });
    let attempts = 0;

    await expect(
      policy.run(async () => {
        attempts += 1;
        throw apiError(503);
      }),
    ).rejects.toThrow(InfobusApiError);

    expect(attempts).toBe(1);
    expect(delays).toEqual([]);
  });

  it('отмена во время паузы прекращает повторы', async () => {
    const controller = new AbortController();
    const signals: (AbortSignal | undefined)[] = [];
    const { policy } = fakePolicy({
      retries: 3,
      signal: controller.signal,
      sleep: async (_ms, signal) => {
        signals.push(signal);
        controller.abort();
      },
    });
    let attempts = 0;

    await expect(
      policy.run(async () => {
        attempts += 1;
        throw apiError(503);
      }),
    ).rejects.toThrow(InfobusApiError);

    expect(attempts).toBe(1);
    expect(signals).toEqual([controller.signal]);
  });

  it('штатная пауза слушает сигнал и не висит после отмены', async () => {
    const controller = new AbortController();
    const policy = createRetryPolicy({
      retries: 3,
      baseDelayMs: 60_000,
      signal: controller.signal,
    });
    let attempts = 0;

    const run = policy.run(async () => {
      attempts += 1;
      throw apiError(503);
    });
    controller.abort();

    await expect(run).rejects.toThrow(InfobusApiError);
    expect(attempts).toBe(1);
  });
});

describe('withRetry', () => {
  it('короткая форма createRetryPolicy().run()', async () => {
    let attempts = 0;

    await expect(
      withRetry(
        async () => {
          attempts += 1;
          if (attempts === 1) {
            throw apiError(500);
          }
          return attempts;
        },
        { retries: 1, jitter: 'none', sleep: async () => undefined },
      ),
    ).resolves.toBe(2);
  });
});

describe('createRetryPolicy: штатная пауза', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('ждёт вычисленную задержку через setTimeout', async () => {
    vi.useFakeTimers();
    const policy = createRetryPolicy({ retries: 1, jitter: 'none' });
    let attempts = 0;

    const run = policy.run(async () => {
      attempts += 1;
      if (attempts === 1) {
        throw apiError(503);
      }
      return 'ok';
    });

    await vi.advanceTimersByTimeAsync(199);
    expect(attempts).toBe(1);

    await vi.advanceTimersByTimeAsync(1);
    await expect(run).resolves.toBe('ok');
    expect(attempts).toBe(2);
  });
});
