import type { CacheConfig } from './cache';
import { createApiError, InfobusError, InfobusParseError } from './errors';
import type { InfobusApiError } from './errors';
import { createRetryPolicy } from './retry';
import type { RetryConfig, RetryPolicy } from './retry';

/** Язык интерфейсных строк. Данные сервер не локализует — см. README. */
export type Lang = 'ru' | 'kk' | 'en';

/** Значение query-параметра. `undefined` — параметр не отправляется. */
export type QueryValue = string | number | boolean | undefined;

/** Минимальная форма `Response`, которой пользуется клиент. */
export interface FetchResponseLike {
  ok: boolean;
  status: number;
  headers?: { get(name: string): string | null };
  text(): Promise<string>;
}

/** Запрос, который клиент делает через `fetch`. */
export interface FetchRequestInit {
  method?: string;
  headers?: Record<string, string>;
  body?: string;
  signal?: AbortSignal;
}

/**
 * Реализация HTTP-транспорта.
 *
 * Совпадает с глобальным `fetch` из Node 18+ и браузера, но описан уже: так
 * подменять транспорт в тестах и воркерах можно одним объектом, без MSW.
 */
export type FetchLike = (url: string, init?: FetchRequestInit) => Promise<FetchResponseLike>;

/** Что хук узнаёт о попытке: с чего начинается любое событие. */
export interface RequestHookInfo {
  /** HTTP-метод: `GET` или `POST`. */
  method: string;
  /** Абсолютный URL запроса. */
  url: string;
  /** Номер попытки, с единицы. Повторы политики увеличивают его. */
  attempt: number;
}

/** Событие `onResponse`: HTTP-обмен состоялся, ответ пришёл. */
export interface ResponseHookInfo extends RequestHookInfo {
  /** HTTP-статус ответа, в том числе не-2xx. */
  status: number;
  /** Миллисекунды от начала попытки до ответа; тело ещё не читали. У кэша — `0`. */
  durationMs: number;
  /** `true` — ответ взят из кэша клиента, в сеть запрос не уходил. */
  cached: boolean;
}

/** Событие `onError`: попытка падает, вызывающему летит ошибка. */
export interface ErrorHookInfo extends RequestHookInfo {
  /** Миллисекунды от начала попытки до отказа. */
  durationMs: number;
  /** Ошибка, которую вот-вот выбросят: та же самая, а не её описание. */
  error: unknown;
}

/**
 * Хуки жизненного цикла запроса — поле {@link InfobusConfig.hooks}.
 *
 * Живут ради телеметрии: логирование, метрики, трейсинг без обёрток вокруг
 * клиента. Запрос не меняют и его результат не трогают.
 *
 * - `onRequest` — перед каждой попыткой, включая повторы политики;
 * - `onResponse` — когда ответ пришёл: и на `2xx`, и на `404`;
 * - `onError` — когда попытка падает: сеть, таймаут, чтение тела, разбор JSON.
 *
 * Хуки синхронные и неблокирующие: клиент их не ждёт, а всё, что из них
 * вылетело (включая отказ асинхронного хука), глотается молча. Сломанный
 * логгер не имеет права уронить запрос — иначе телеметрия станет ещё одной
 * точкой отказа на пути к данным.
 */
export interface RequestHooks {
  onRequest?(info: RequestHookInfo): void;
  onResponse?(info: ResponseHookInfo): void;
  onError?(info: ErrorHookInfo): void;
}

/** Настройки клиента. Все поля необязательны. */
export interface InfobusConfig {
  /** База API. По умолчанию `https://infobus.kz`. */
  baseUrl?: string;
  /** Таймаут одного запроса в миллисекундах. По умолчанию `15000`; `0` — без таймаута. */
  timeoutMs?: number;
  /** Язык, который модули подставляют в запросы. По умолчанию `ru`. */
  lang?: Lang;
  /** Свой транспорт: тесты, воркеры, прокси. По умолчанию `globalThis.fetch`. */
  fetch?: FetchLike;
  /**
   * Кэш ответов в памяти. По умолчанию `false` — клиент ничего не запоминает.
   *
   * Кэшируются только справочные методы (`countries`, `cities`, `allCities`,
   * `city`, `routes`, `stationCatalog`, `messages`, `messagesParsed`) и только
   * те, что перечислены в `methods`. Живые данные — `busses`, `prediction`,
   * `routesAtStation`, `busAmounts`, `routeAmount`, `findPath`, `closedRoads`,
   * `transportTypes` — не кэшируются никогда: устаревший ответ там не менее
   * правдоподобен, чем свежий, поэтому такой кэш молча врёт вместо того, чтобы
   * ошибиться заметно.
   *
   * Значение хранится по ссылке, без копирования: ответы считаются
   * неизменяемыми, поэтому не мутируйте то, что вернул метод.
   *
   * ```ts
   * new InfobusClient({ cache: { ttlMs: 60_000 } }); // только справочники, минута
   * new InfobusClient({ cache: { ttlMs: Infinity, methods: ['routes'] } }); // только маршруты
   * ```
   */
  cache?: CacheConfig | false;
  /**
   * Повторы для идемпотентных запросов. По умолчанию `false` — одна попытка,
   * ровно как без ретраев.
   *
   * Повторяются только `GET`-запросы (`get`, `getText`): их безопасно
   * повторить, ответ от этого не меняется. `POST /statistic/add`
   * (`sendRouteView`, `sendStationView`) не повторяется никогда — это запись в
   * чужую аналитику, и каждый повтор добавляет туда лишнее событие.
   *
   * `retries` по умолчанию `0`, поэтому `retry: {}` повторов не включает —
   * число попыток нужно указать явно.
   *
   * ```ts
   * new InfobusClient({ retry: { retries: 2 } }); // 503 → ещё две попытки
   * ```
   */
  retry?: RetryConfig | false;
  /**
   * Хуки жизненного цикла запроса: логирование, метрики, трейсинг. По
   * умолчанию не заданы — клиент не зовёт ничего.
   *
   * Отправка каждой попытки — `onRequest`, пришедший ответ — `onResponse`,
   * упавшая попытка — `onError`. Повторы политики видны как отдельные попытки:
   * `attempt` растёт с единицы. Попадание в кэш — это `onResponse` с
   * `cached: true` и `durationMs: 0`, без `onRequest`: в сеть никто не ходил.
   *
   * ```ts
   * new InfobusClient({
   *   hooks: {
   *     onRequest: ({ method, url, attempt }) => log.debug({ method, url, attempt }, 'infobus'),
   *     onResponse: ({ status, durationMs, cached }) =>
   *       metrics.timing('infobus.request', durationMs, { status, cached }),
   *     onError: ({ error, url }) => log.warn({ err: error, url }, 'infobus failed'),
   *   },
   * });
   * ```
   */
  hooks?: RequestHooks;
}

const DEFAULT_BASE_URL = 'https://infobus.kz';
const DEFAULT_TIMEOUT_MS = 15_000;
const LANGUAGES: readonly Lang[] = ['ru', 'kk', 'en'];

/**
 * Транспортный слой: собирает URL, ходит в сеть, поднимает ошибки.
 *
 * Модули эндпоинтов получают готовый `HttpCore` и не занимаются ни fetch, ни
 * таймаутами, ни разбором ошибок:
 *
 * ```ts
 * export function getRouteAmount(core: HttpCore, cityId: number): Promise<number> {
 *   return core.get<number>(`/cities/${cityId}/routeamount`);
 * }
 * ```
 */
export class HttpCore {
  readonly config: {
    baseUrl: string;
    timeoutMs: number;
    lang: Lang;
    fetch: FetchLike;
    /** Собранная политика повторов; `null` — повторов нет. */
    retry: RetryPolicy | null;
    /** Хуки жизненного цикла запроса; пустой объект — не заданы. */
    hooks: RequestHooks;
  };

  /** URL последнего запроса, собранного транспортом. См. {@link HttpCore.lastUrl}. */
  private sentUrl: string | null = null;

  constructor(config: InfobusConfig = {}) {
    const baseUrl = normalizeBaseUrl(config.baseUrl ?? DEFAULT_BASE_URL);

    const timeoutMs = config.timeoutMs ?? DEFAULT_TIMEOUT_MS;
    if (!Number.isFinite(timeoutMs) || timeoutMs < 0) {
      throw new TypeError(
        `timeoutMs must be a non-negative number, got ${String(config.timeoutMs)}`,
      );
    }

    const lang = config.lang ?? 'ru';
    if (!LANGUAGES.includes(lang)) {
      throw new TypeError(
        `lang must be one of ${LANGUAGES.join(', ')}, got ${String(config.lang)}`,
      );
    }

    this.config = {
      baseUrl,
      timeoutMs,
      lang,
      fetch: config.fetch ?? defaultFetch(),
      retry: resolveRetry(config.retry),
      hooks: config.hooks ?? {},
    };
  }

  /**
   * Собирает абсолютный URL. Значения кодируются через `URLSearchParams`,
   * `undefined` пропускается: так модуль может передать `{ lang }` и не думать,
   * задан ли язык.
   */
  url(path: string, query?: Record<string, QueryValue>): string {
    const normalizedPath = path.startsWith('/') ? path : `/${path}`;
    const params = new URLSearchParams();

    if (query) {
      for (const [key, value] of Object.entries(query)) {
        if (value === undefined) {
          continue;
        }
        params.append(key, String(value));
      }
    }

    const search = params.toString();
    return search.length > 0
      ? `${this.config.baseUrl}${normalizedPath}?${search}`
      : `${this.config.baseUrl}${normalizedPath}`;
  }

  /**
   * URL, который транспорт собрал для последнего запроса.
   *
   * Нужен клиенту: при попадании в кэш запрос никуда не уходит, а хук
   * `onResponse` всё равно должен назвать тот URL, за которым кэш ходил в сеть
   * в прошлый раз. Поле ставится синхронно в начале отправки, до первого
   * `await`, поэтому клиент успевает прочитать его сразу после вызова
   * загрузчика.
   *
   * @internal зовёт только `InfobusClient`, наружу это не нужно
   */
  lastUrl(): string | null {
    return this.sentUrl;
  }

  /**
   * Сообщает хуку `onResponse` о попадании в кэш.
   *
   * Зовёт `InfobusClient`: кэш живёт у него, а то, как выглядят хуки, — дело
   * транспорта. Запроса не было, поэтому `durationMs: 0` и `cached: true`, а
   * статус — `200`: ошибки не кэшируются, в кэше лежат только успешные ответы.
   *
   * @param method HTTP-метод запроса, который обслужил кэш
   * @param url URL, за которым кэш сходил в сеть
   *
   * @internal зовёт только `InfobusClient`, наружу это не нужно
   */
  reportCacheHit(method: string, url: string): void {
    callHook(this.config.hooks.onResponse, {
      method,
      url,
      attempt: 1,
      status: 200,
      durationMs: 0,
      cached: true,
    });
  }

  /**
   * GET + `JSON.parse`. Не-2xx → {@link InfobusApiError}, битый JSON → {@link InfobusParseError}.
   *
   * При включённом `retry` запрос повторяется по политике. Разбор тела входит в
   * попытку: `InfobusParseError` политика не повторяет — повтор принёс бы тот же
   * битый ответ.
   */
  async get<T>(path: string, query?: Record<string, QueryValue>): Promise<T> {
    const url = this.url(path, query);
    return this.retrying((attempt) => this.getOnce<T>(url, attempt));
  }

  private async getOnce<T>(url: string, attempt: number): Promise<T> {
    const ctx: Attempt = { method: 'GET', url, attempt, startedAt: Date.now() };
    const response = await this.send(ctx);
    const body = await this.readBody(ctx, response);

    if (!response.ok) {
      throw apiError(response, url, body);
    }

    try {
      return JSON.parse(body) as T;
    } catch (error) {
      const failure = new InfobusParseError(`Response from ${url} is not valid JSON`, {
        cause: error,
      });
      this.notifyError(ctx, failure);
      throw failure;
    }
  }

  /**
   * GET сырого текста — без `JSON.parse`, ровно как пришло.
   *
   * Нужен там, где сервер отдаёт не JSON: языковые бандлы
   * `GET /bundle/Messages_{lang}.properties` приходят как
   * `application/octet-stream`, внутри Java-properties с `\uXXXX`. Гонять их
   * через {@link get} нельзя — `JSON.parse` упадёт с {@link InfobusParseError},
   * — а декодировать эскейпы здесь не дело: это работа `parseProperties`.
   *
   * Таймаут, отмена и маппинг ошибок те же, что у {@link get}: не-2xx
   * превращается в {@link InfobusApiError}, тело уходит в `body`, причина — в
   * `detail`.
   *
   * @param path путь от корня API
   * @param query query-параметры; `undefined` не отправляется
   * @returns тело ответа строкой как есть
   */
  async getText(path: string, query?: Record<string, QueryValue>): Promise<string> {
    const url = this.url(path, query);
    return this.retrying((attempt) => this.getTextOnce(url, attempt));
  }

  private async getTextOnce(url: string, attempt: number): Promise<string> {
    const ctx: Attempt = { method: 'GET', url, attempt, startedAt: Date.now() };
    const response = await this.send(ctx, { headers: { accept: 'text/plain' } });
    const body = await this.readBody(ctx, response);

    if (!response.ok) {
      throw apiError(response, url, body);
    }

    return body;
  }

  /**
   * POST с телом `application/x-www-form-urlencoded` (контракт `POST /statistic/add`).
   * Тело ответа не разбирается: сервис отвечает `{}`.
   *
   * Не повторяется никогда, даже при включённом `retry`: это запись в чужую
   * аналитику, и повтор после таймаута добавит событие второй раз. `fetch` при
   * таймауте не знает, дошёл ли запрос, — значит, идемпотентным такой повтор
   * назвать нельзя.
   */
  async postForm(
    path: string,
    payload: Record<string, string | number | undefined>,
  ): Promise<void> {
    const url = this.url(path);
    const body = new URLSearchParams();

    for (const [key, value] of Object.entries(payload)) {
      if (value === undefined) {
        continue;
      }
      body.append(key, String(value));
    }

    const ctx: Attempt = { method: 'POST', url, attempt: 1, startedAt: Date.now() };
    const response = await this.send(ctx, {
      headers: { 'content-type': 'application/x-www-form-urlencoded; charset=UTF-8' },
      body: body.toString(),
    });
    const text = await this.readBody(ctx, response);

    if (!response.ok) {
      throw apiError(response, url, text);
    }
  }

  /**
   * Прогоняет попытку через политику повторов, если она включена.
   *
   * Повтор живёт здесь, а не в методах эндпоинтов: `api/*` про ретраи не знают,
   * а кэш клиента вызывает `get`/`getText` внутри своей загрузки — поэтому в
   * кэш попадает только успешный ответ, а не каждая попытка.
   *
   * Номер попытки считается здесь же: политика знает его внутри, но наружу
   * отдаёт только решение о повторе. Счётчик повторяет её нумерацию один в
   * один — первая попытка это `1`, — поэтому хуки и `shouldRetry` говорят об
   * одном и том же.
   */
  private retrying<T>(task: (attempt: number) => Promise<T>): Promise<T> {
    const retry = this.config.retry;
    if (retry === null) {
      return task(1);
    }

    let attempt = 0;
    return retry.run(() => {
      attempt += 1;
      return task(attempt);
    });
  }

  private async send(
    attempt: Attempt,
    extra?: { headers?: Record<string, string>; body?: string },
  ): Promise<FetchResponseLike> {
    const { fetch, timeoutMs, hooks } = this.config;
    const controller = new AbortController();
    const timer = timeoutMs > 0 ? setTimeout(() => controller.abort(), timeoutMs) : undefined;

    // клиент запоминает url для хука попадания в кэш: это происходит до первого await
    this.sentUrl = attempt.url;
    callHook(hooks.onRequest, {
      method: attempt.method,
      url: attempt.url,
      attempt: attempt.attempt,
    });

    try {
      const response = await fetch(attempt.url, {
        method: attempt.method,
        headers: { accept: 'application/json', ...extra?.headers },
        ...(extra?.body === undefined ? {} : { body: extra.body }),
        signal: controller.signal,
      });

      callHook(hooks.onResponse, {
        method: attempt.method,
        url: attempt.url,
        attempt: attempt.attempt,
        status: response.status,
        durationMs: Date.now() - attempt.startedAt,
        cached: false,
      });
      return response;
    } catch (error) {
      // таймаут выглядит как AbortError — отличаем его от обрыва сети
      const failure = controller.signal.aborted
        ? createApiError(0, attempt.url, '', `Request timed out after ${timeoutMs} ms`)
        : new InfobusError(`Network request to ${attempt.url} failed`, { cause: error });

      this.notifyError(attempt, failure);
      throw failure;
    } finally {
      if (timer !== undefined) {
        clearTimeout(timer);
      }
    }
  }

  /** Читает тело ответа; отказ чтения — `InfobusParseError` и событие `onError`. */
  private async readBody(attempt: Attempt, response: FetchResponseLike): Promise<string> {
    try {
      return await response.text();
    } catch (error) {
      const failure = new InfobusParseError('Failed to read response body', { cause: error });
      this.notifyError(attempt, failure);
      throw failure;
    }
  }

  /** Отдаёт ошибку хуку `onError` — ровно перед тем, как её выбросить. */
  private notifyError(attempt: Attempt, error: unknown): void {
    callHook(this.config.hooks.onError, {
      method: attempt.method,
      url: attempt.url,
      attempt: attempt.attempt,
      durationMs: Date.now() - attempt.startedAt,
      error,
    });
  }
}

/** Что известно про одну попытку: без этого хукам нечего рассказать. */
interface Attempt {
  method: string;
  url: string;
  attempt: number;
  /** Момент старта попытки — от него считается `durationMs`. */
  startedAt: number;
}

/**
 * Собирает ошибку ответа и заодно забирает `Retry-After`, если он есть.
 *
 * Заголовок читается здесь, а разбирается в политике повторов: `HttpCore` не
 * должен знать, что в `Retry-After` бывают секунды и HTTP-даты.
 */
function apiError(response: FetchResponseLike, url: string, body: string): InfobusApiError {
  const retryAfter = response.headers?.get('retry-after') ?? undefined;
  return createApiError(response.status, url, body, undefined, retryAfter);
}

/**
 * Готовит политику повторов из конфига.
 *
 * `retries: 0` (в том числе `retry: {}`) — это выключено: оборачивать запрос в
 * цикл из одной итерации незачем.
 */
function resolveRetry(config: RetryConfig | false | undefined): RetryPolicy | null {
  if (config === undefined || config === false) {
    return null;
  }
  const policy = createRetryPolicy(config);
  return policy.retries > 0 ? policy : null;
}

function normalizeBaseUrl(baseUrl: string): string {
  const trimmed = baseUrl.trim();
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new TypeError(`baseUrl must be an absolute http(s) URL, got ${trimmed}`);
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new TypeError(`baseUrl must be an absolute http(s) URL, got ${trimmed}`);
  }
  // слеш на конце ломает склейку: baseUrl + '/cities' дал бы '//cities'
  return trimmed.replace(/\/+$/, '');
}

function defaultFetch(): FetchLike {
  const native = globalThis.fetch;
  if (typeof native !== 'function') {
    throw new TypeError(
      'globalThis.fetch is not available; pass config.fetch (Node.js 22.18+ has it built in)',
    );
  }
  return native as unknown as FetchLike;
}

/**
 * Зовёт хук и глотает всё, что из него вылетело.
 *
 * Хуки — телеметрия, а не часть контракта запроса: упавший логгер не должен
 * ронять вызов и не должен подменять его ошибку. Асинхронный хук клиент не
 * ждёт, но его промис гасит: иначе отказ всплыл бы unhandled rejection и убил
 * процесс в Node.
 */
function callHook<Info>(hook: ((info: Info) => void) | undefined, info: Info): void {
  if (hook === undefined) {
    return;
  }

  try {
    const result = hook(info) as unknown;
    if (isPromiseLike(result)) {
      result.then(undefined, () => undefined);
    }
  } catch {
    // молча: телеметрия не имеет права ломать запрос
  }
}

function isPromiseLike(value: unknown): value is PromiseLike<unknown> {
  return typeof (value as { then?: unknown } | null | undefined)?.then === 'function';
}
