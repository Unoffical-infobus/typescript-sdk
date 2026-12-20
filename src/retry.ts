/**
 * Повторы для идемпотентных запросов: экспоненциальный backoff, jitter и
 * уважение к `Retry-After`.
 *
 * Модуль, как и `cache.ts`, ничего не знает про транспорт: `HttpCore` берёт
 * отсюда политику и оборачивает в неё GET. Снаружи его тоже можно взять — если
 * нужно повторить что-то своё (см. {@link withRetry}).
 *
 * ```ts
 * const policy = createRetryPolicy({ retries: 2 });
 * const rows = await policy.run(() => core.get('/cities/6/routes'));
 * ```
 */

import { InfobusApiError, InfobusError, InfobusParseError } from './errors';

/**
 * Как разбрасывать задержку между попытками.
 *
 * - `none` — ровно вычисленный backoff: предсказуемо, но все клиенты бьют в
 *   упавший сервер одновременно;
 * - `full` — случайное значение от нуля до backoff;
 * - `equal` — половина backoff плюс случайная половина: и разброс есть, и
 *   нижняя граница не даёт долбить сервер чаще, чем раз в `backoff / 2`.
 */
export type RetryJitter = 'none' | 'full' | 'equal';

/** Настройки политики повторов — поле `InfobusConfig.retry`. */
export interface RetryOptions {
  /** Сколько раз повторить после первой неудачи. `0` — повторов нет. По умолчанию `0`. */
  retries?: number;
  /** Задержка перед вторым запросом в миллисекундах. По умолчанию `200`. */
  baseDelayMs?: number;
  /** Потолок задержки в миллисекундах. По умолчанию `5000`. */
  maxDelayMs?: number;
  /** Во сколько раз растёт задержка с каждой попыткой. По умолчанию `2`. */
  factor?: number;
  /** Разброс задержки. По умолчанию `equal`. */
  jitter?: RetryJitter;
  /**
   * Решение «повторять ли эту ошибку». `attempt` — номер неудавшейся попытки,
   * начиная с `1`. По умолчанию повторяются `status` из
   * {@link DEFAULT_RETRY_STATUSES} и обрывы сети; `400`/`401`/`403`/`404` и
   * {@link InfobusParseError} — никогда.
   */
  shouldRetry?: (error: unknown, attempt: number) => boolean;
  /**
   * Отмена: отменённый сигнал выключает повторы, а пауза между попытками
   * прерывается сразу, не досыпая остаток.
   */
  signal?: AbortSignal;
  /** Источник времени для разбора `Retry-After`-даты. По умолчанию `Date.now`. */
  now?: () => number;
  /** Источник случайности для jitter. По умолчанию `Math.random`. */
  random?: () => number;
  /** Пауза между попытками; инжектируется в тестах. По умолчанию `setTimeout`. */
  sleep?: (delayMs: number, signal?: AbortSignal) => Promise<void>;
}

/** То же, что {@link RetryOptions}: имя для поля `InfobusConfig.retry`. */
export type RetryConfig = RetryOptions;

/** Собранная политика: настройки, решение о повторе, задержка и сам цикл. */
export interface RetryPolicy {
  /** Сколько повторов разрешено: `0` — одна попытка. */
  readonly retries: number;
  /** Задержка перед вторым запросом. */
  readonly baseDelayMs: number;
  /** Потолок задержки. */
  readonly maxDelayMs: number;
  /** Множитель backoff. */
  readonly factor: number;
  /** Выбранный разброс задержки. */
  readonly jitter: RetryJitter;
  /** Повторять ли ошибку, случившуюся на попытке `attempt` (с единицы). */
  shouldRetry(error: unknown, attempt: number): boolean;
  /** Сколько ждать перед повтором после ошибки на попытке `attempt`, в миллисекундах. */
  delayFor(error: unknown, attempt: number): number;
  /** Выполняет задачу, повторяя её по политике; последнюю ошибку пробрасывает. */
  run<T>(task: () => Promise<T>): Promise<T>;
}

/**
 * Статусы, которые имеет смысл повторить.
 *
 * `0` — запрос не дошёл: таймаут. `429` — просят подождать, но иногда без
 * `Retry-After`. Остальные — серверная сторона: 500 (у этого API ещё и кривой
 * `strconv` на нечисловом id), 502/503/504 — шлюз и перегрузка. `404`/`400`
 * здесь нет намеренно: повтор вернёт тот же ответ.
 */
export const DEFAULT_RETRY_STATUSES: readonly number[] = [0, 429, 500, 502, 503, 504];

const DEFAULT_RETRIES = 0;
const DEFAULT_BASE_DELAY_MS = 200;
const DEFAULT_MAX_DELAY_MS = 5_000;
const DEFAULT_FACTOR = 2;
const JITTERS: readonly RetryJitter[] = ['none', 'full', 'equal'];

/**
 * Собирает политику повторов.
 *
 * Настройки проверяются сразу: кривой `retries`/`factor` — `TypeError` в
 * конструкторе клиента, а не в первом запросе.
 *
 * ```ts
 * const policy = createRetryPolicy({ retries: 2, baseDelayMs: 200 });
 * await policy.run(() => fetchSomething());
 * ```
 *
 * @param options настройки; все поля необязательны
 */
export function createRetryPolicy(options: RetryOptions = {}): RetryPolicy {
  const retries = options.retries ?? DEFAULT_RETRIES;
  if (!Number.isInteger(retries) || retries < 0) {
    throw new TypeError(`retries must be a non-negative integer, got ${String(options.retries)}`);
  }

  const baseDelayMs = options.baseDelayMs ?? DEFAULT_BASE_DELAY_MS;
  if (!Number.isFinite(baseDelayMs) || baseDelayMs < 0) {
    throw new TypeError(
      `baseDelayMs must be a non-negative number, got ${String(options.baseDelayMs)}`,
    );
  }

  const maxDelayMs = options.maxDelayMs ?? DEFAULT_MAX_DELAY_MS;
  if (!Number.isFinite(maxDelayMs) || maxDelayMs < 0) {
    throw new TypeError(
      `maxDelayMs must be a non-negative number, got ${String(options.maxDelayMs)}`,
    );
  }

  const factor = options.factor ?? DEFAULT_FACTOR;
  if (!Number.isFinite(factor) || factor < 1) {
    throw new TypeError(`factor must be a number >= 1, got ${String(options.factor)}`);
  }

  const jitter = options.jitter ?? 'equal';
  if (!JITTERS.includes(jitter)) {
    throw new TypeError(
      `jitter must be one of ${JITTERS.join(', ')}, got ${String(options.jitter)}`,
    );
  }

  const signal = options.signal;
  const now = options.now ?? Date.now;
  const random = options.random ?? Math.random;
  const sleep = options.sleep ?? defaultSleep;
  const shouldRetry = options.shouldRetry ?? defaultShouldRetry;
  // функция, а не поле: TS иначе сужает `signal?.aborted` до `false` после первой
  // проверки и не верит, что пауза могла всё изменить
  const aborted = (): boolean => signal?.aborted === true;

  const delayFor = (error: unknown, attempt: number): number => {
    // сервер сам сказал, когда приходить: спорить с ним бессмысленно
    const requested = retryAfterMs(error, now());
    if (requested !== undefined) {
      return Math.min(requested, maxDelayMs);
    }

    const ceiling = Math.min(baseDelayMs * factor ** Math.max(0, attempt - 1), maxDelayMs);
    switch (jitter) {
      case 'full':
        return ceiling * random();
      case 'equal':
        return ceiling / 2 + (ceiling / 2) * random();
      case 'none':
        return ceiling;
    }
  };

  return {
    retries,
    baseDelayMs,
    maxDelayMs,
    factor,
    jitter,
    shouldRetry,
    delayFor,

    async run<T>(task: () => Promise<T>): Promise<T> {
      let attempt = 1;
      for (;;) {
        try {
          return await task();
        } catch (error) {
          // потолок попыток и отмена важнее политики: дальше только отдаём ошибку
          if (attempt > retries || aborted() || !shouldRetry(error, attempt)) {
            throw error;
          }

          await sleep(delayFor(error, attempt), signal);
          // пауза могла оборваться сигналом — тогда вторая попытка не нужна
          if (aborted()) {
            throw error;
          }
          attempt += 1;
        }
      }
    },
  };
}

/**
 * Короткая форма: создать политику и сразу выполнить задачу.
 *
 * ```ts
 * const rows = await withRetry(() => core.get('/cities/6/routes'), { retries: 2 });
 * ```
 *
 * @param task что повторять
 * @param options настройки политики
 */
export function withRetry<T>(task: () => Promise<T>, options: RetryOptions = {}): Promise<T> {
  return createRetryPolicy(options).run(task);
}

/**
 * Дефолтное решение о повторе.
 *
 * `InfobusParseError` — не повторяется: тело пришло, просто не JSON, повтор
 * принесёт то же самое. `InfobusApiError` — по статусу из
 * {@link DEFAULT_RETRY_STATUSES}. Обычный `InfobusError` — это обрыв сети до
 * ответа (таймаут приходит как статус `0`), его повторить стоит. Отмену
 * отсекает сигнал в `run`, а не тип ошибки.
 */
function defaultShouldRetry(error: unknown, _attempt: number): boolean {
  if (error instanceof InfobusParseError) {
    return false;
  }
  if (error instanceof InfobusApiError) {
    return DEFAULT_RETRY_STATUSES.includes(error.status);
  }
  return error instanceof InfobusError;
}

/**
 * Задержка из `Retry-After`, если сервер её прислал.
 *
 * Заголовок допускает два вида: число секунд и HTTP-дату. Секунды берём как
 * есть, дату пересчитываем от текущего момента. Мусор игнорируем — тогда
 * работает обычный backoff.
 */
function retryAfterMs(error: unknown, now: number): number | undefined {
  if (!(error instanceof InfobusApiError) || error.retryAfter === undefined) {
    return undefined;
  }

  const value = error.retryAfter.trim();
  if (value === '') {
    return undefined;
  }
  if (/^\d+$/.test(value)) {
    return Number(value) * 1_000;
  }

  const date = Date.parse(value);
  return Number.isNaN(date) ? undefined : Math.max(0, date - now);
}

/**
 * Пауза по умолчанию: `setTimeout`, который слушает сигнал.
 *
 * Отмена не отклоняет промис, а разрешает его раньше срока — решение
 * «повторять или нет» принимает `run`, ему и отдавать ошибку.
 */
function defaultSleep(delayMs: number, signal?: AbortSignal): Promise<void> {
  if (delayMs <= 0 || signal?.aborted === true) {
    return Promise.resolve();
  }

  return new Promise<void>((resolve) => {
    const finish = (): void => {
      clearTimeout(timer);
      signal?.removeEventListener('abort', finish);
      resolve();
    };

    const timer = setTimeout(finish, delayMs);
    signal?.addEventListener('abort', finish, { once: true });
  });
}
