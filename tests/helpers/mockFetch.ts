import type { FetchLike, FetchRequestInit } from '../../src/core';

/** Один записанный вызов транспорта. */
export interface MockCall {
  url: string;
  init?: FetchRequestInit;
}

/**
 * Минимальный ответ, который устраивает `FetchLike`.
 *
 * Совпадает по форме с настоящим `Response` в той части, которую читает клиент.
 */
export interface MockResponse {
  ok: boolean;
  status: number;
  headers: { get(name: string): string | null };
  text(): Promise<string>;
}

/**
 * Что подставить на очередной вызов.
 *
 * - готовый {@link MockResponse};
 * - `Error` — вызов отклонится этим исключением (обрыв сети);
 * - функция — когда ответ зависит от запроса (например, ждать `signal`).
 */
export type MockHandler =
  | MockResponse
  | Error
  | ((call: MockCall) => MockResponse | Promise<MockResponse>);

/** Результат {@link captureFetch}. */
export interface CaptureFetchResult {
  /** Готовый транспорт: подставляйте в `new HttpCore({ fetch })`. */
  fetch: FetchLike;
  /** Вызовы по порядку; `url` уже абсолютный. */
  calls: MockCall[];
  /** Сколько ответов осталось в очереди. */
  pending(): number;
}

/**
 * Собирает ответ с JSON-телом.
 *
 * @param body любое значение, сериализуется через `JSON.stringify`
 * @param status HTTP-статус, по умолчанию `200`
 */
export function jsonResponse(body: unknown, status = 200): MockResponse {
  return buildResponse(JSON.stringify(body) ?? '', status, 'application/json; charset=utf-8');
}

/**
 * Собирает ответ с текстовым телом — для `404 page not found`, HTML или бандлов.
 *
 * @param text тело как есть
 * @param status HTTP-статус, по умолчанию `200`
 * @param contentType значение `content-type`, по умолчанию `text/plain; charset=utf-8`
 */
export function textResponse(
  text: string,
  status = 200,
  contentType = 'text/plain; charset=utf-8',
): MockResponse {
  return buildResponse(text, status, contentType);
}

/**
 * Транспорт-заглушка: отдаёт ответы по очереди и записывает вызовы.
 *
 * ```ts
 * const { fetch, calls } = captureFetch([jsonResponse(45)]);
 * const core = new HttpCore({ fetch });
 * await expect(core.get('/cities/6/routeamount')).resolves.toBe(45);
 * expect(calls[0]?.url).toBe('https://infobus.kz/cities/6/routeamount');
 * ```
 *
 * Очередь короче числа запросов — вызов упадёт с понятной ошибкой, а не
 * вернёт `undefined`.
 */
export function captureFetch(responses: readonly MockHandler[]): CaptureFetchResult {
  const queue = [...responses];
  const calls: MockCall[] = [];

  const fetch: FetchLike = async (url, init) => {
    const call: MockCall = init === undefined ? { url } : { url, init };
    calls.push(call);

    if (queue.length === 0) {
      throw new Error(`mockFetch: no responses left, unexpected request to ${url}`);
    }

    const handler = queue.shift() as MockHandler;
    if (handler instanceof Error) {
      throw handler;
    }
    if (typeof handler === 'function') {
      return handler(call);
    }
    return handler;
  };

  return {
    fetch,
    calls,
    pending: () => queue.length,
  };
}

function buildResponse(text: string, status: number, contentType: string): MockResponse {
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: {
      get: (name) => (name.toLowerCase() === 'content-type' ? contentType : null),
    },
    text: () => Promise.resolve(text),
  };
}
