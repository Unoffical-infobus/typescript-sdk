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
  };

  constructor(config: InfobusConfig = {}) {
    const baseUrl = normalizeBaseUrl(config.baseUrl ?? DEFAULT_BASE_URL);

    const timeoutMs = config.timeoutMs ?? DEFAULT_TIMEOUT_MS;
    if (!Number.isFinite(timeoutMs) || timeoutMs < 0) {
      throw new TypeError(`timeoutMs must be a non-negative number, got ${String(config.timeoutMs)}`);
    }

    const lang = config.lang ?? 'ru';
    if (!LANGUAGES.includes(lang)) {
      throw new TypeError(`lang must be one of ${LANGUAGES.join(', ')}, got ${String(config.lang)}`);
    }

    this.config = {
      baseUrl,
      timeoutMs,
      lang,
      fetch: config.fetch ?? defaultFetch(),
      retry: resolveRetry(config.retry),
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
   * GET + `JSON.parse`. Не-2xx → {@link InfobusApiError}, битый JSON → {@link InfobusParseError}.
   *
   * При включённом `retry` запрос повторяется по политике. Разбор тела входит в
   * попытку: `InfobusParseError` политика не повторяет — повтор принёс бы тот же
   * битый ответ.
   */
  async get<T>(path: string, query?: Record<string, QueryValue>): Promise<T> {
    const url = this.url(path, query);
    return this.retrying(() => this.getOnce<T>(url));
  }

  private async getOnce<T>(url: string): Promise<T> {
    const response = await this.send(url, 'GET');
    const body = await readBody(response);

    if (!response.ok) {
      throw apiError(response, url, body);
    }

    try {
      return JSON.parse(body) as T;
    } catch (error) {
      throw new InfobusParseError(`Response from ${url} is not valid JSON`, { cause: error });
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
    return this.retrying(() => this.getTextOnce(url));
  }

  private async getTextOnce(url: string): Promise<string> {
    const response = await this.send(url, 'GET', { headers: { accept: 'text/plain' } });
    const body = await readBody(response);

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

    const response = await this.send(url, 'POST', {
      headers: { 'content-type': 'application/x-www-form-urlencoded; charset=UTF-8' },
      body: body.toString(),
    });
    const text = await readBody(response);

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
   */
  private retrying<T>(attempt: () => Promise<T>): Promise<T> {
    const retry = this.config.retry;
    return retry === null ? attempt() : retry.run(attempt);
  }

  private async send(
    url: string,
    method: string,
    extra?: { headers?: Record<string, string>; body?: string },
  ): Promise<FetchResponseLike> {
    const { fetch, timeoutMs } = this.config;
    const controller = new AbortController();
    const timer =
      timeoutMs > 0 ? setTimeout(() => controller.abort(), timeoutMs) : undefined;

    try {
      return await fetch(url, {
        method,
        headers: { accept: 'application/json', ...extra?.headers },
        ...(extra?.body === undefined ? {} : { body: extra.body }),
        signal: controller.signal,
      });
    } catch (error) {
      // таймаут выглядит как AbortError — отличаем его от обрыва сети
      if (controller.signal.aborted) {
        throw createApiError(0, url, '', `Request timed out after ${timeoutMs} ms`);
      }
      throw new InfobusError(`Network request to ${url} failed`, { cause: error });
    } finally {
      if (timer !== undefined) {
        clearTimeout(timer);
      }
    }
  }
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
      'globalThis.fetch is not available; pass config.fetch (Node.js 18+ has it built in)',
    );
  }
  return native as unknown as FetchLike;
}

async function readBody(response: FetchResponseLike): Promise<string> {
  try {
    return await response.text();
  } catch (error) {
    throw new InfobusParseError('Failed to read response body', { cause: error });
  }
}
