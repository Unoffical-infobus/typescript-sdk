/**
 * Ошибки клиента.
 *
 * Иерархия плоская и короткая, чтобы вызывающему коду было достаточно одного
 * `instanceof`:
 *
 * - {@link InfobusApiError} — сервер ответил не-2xx (или запрос не дошёл: `status: 0`);
 * - {@link InfobusParseError} — тело пришло, но это не JSON;
 * - {@link InfobusError} — всё остальное: сеть, отмена, внутренние сбои.
 */

/** Базовая ошибка клиента. Ловите её, если не нужны детали. */
export class InfobusError extends Error {
  constructor(message: string, options?: ErrorOptions) {
    super(message, options);
    this.name = 'InfobusError';
  }
}

/** Что положить в {@link InfobusApiError}. */
export interface InfobusApiErrorInit {
  /** HTTP-статус; `0` — запрос не дошёл (таймаут, обрыв). */
  status: number;
  /** Абсолютный URL запроса. */
  url: string;
  /** Сырое тело ответа как есть. Пустая строка, если тела нет. */
  body: string;
  /** Код из тела `{"code":400,...}`, если сервер его прислал. */
  code?: number;
  /**
   * Человекочитаемая причина: строка `error` из Go-тела, обрезанный текст
   * не-JSON тела или готовое сообщение для таймаута.
   */
  detail?: string;
  /**
   * Значение заголовка `Retry-After` как пришло от сервера: секунды или
   * HTTP-дата. Заполняется, только если сервер его прислал; разбирает его
   * политика повторов.
   */
  retryAfter?: string;
}

/**
 * Ответ сервера с ошибкой.
 *
 * Разбирает тело `{"code":400,"error":"strconv.ParseInt: ..."}`, которое сервис
 * отдаёт на нечисловые id и на провал валидатора. Для остальных тел (`{}`,
 * `404 page not found`, HTML от nginx) `code` и `detail` могут отсутствовать —
 * смотрите `body` и `status`.
 */
export class InfobusApiError extends InfobusError {
  /** HTTP-статус ответа; `0` — запрос не дошёл. */
  readonly status: number;
  /** Код из тела ответа, если сервер его продублировал. */
  readonly code?: number;
  /** Текст ошибки из тела или обрезанный сырой ответ. */
  readonly detail?: string;
  /** Абсолютный URL запроса. */
  readonly url: string;
  /** Сырое тело ответа без изменений. */
  readonly body: string;
  /** `Retry-After` как пришёл, если сервер его прислал; иначе `undefined`. */
  readonly retryAfter?: string;

  constructor(init: InfobusApiErrorInit) {
    const label = init.status > 0 ? `HTTP ${init.status}` : 'network';
    const suffix = init.detail ? ` — ${init.detail}` : '';
    super(`Request to ${init.url} failed (${label})${suffix}`);
    this.name = 'InfobusApiError';
    this.status = init.status;
    this.code = init.code;
    this.detail = init.detail;
    this.url = init.url;
    this.body = init.body;
    this.retryAfter = init.retryAfter;
  }
}

/** Тело ответа не разобралось как JSON. */
export class InfobusParseError extends InfobusError {
  constructor(message: string, options?: ErrorOptions) {
    super(message, options);
    this.name = 'InfobusParseError';
  }
}

/** Длиннее в `detail` не нужно: тело уже целиком лежит в `body`. */
const MAX_DETAIL_LENGTH = 200;

/**
 * Собирает {@link InfobusApiError} из статуса и тела.
 *
 * Порядок разбора: пробуем JSON; если это объект и в нём есть `code`/`error` —
 * берём их. Если тело не JSON — в `detail` уходит обрезанный текст (так ловится
 * `404 page not found` от приложения и HTML от nginx). Пустой объект `{}`
 * оставляет `code` и `detail` пустыми: разбирать там нечего.
 *
 * @param status HTTP-статус; `0` — запрос не дошёл
 * @param url абсолютный URL запроса
 * @param body сырое тело ответа
 * @param detail готовая причина, если её не надо доставать из тела
 * @param retryAfter значение заголовка `Retry-After`, как пришло
 * @internal для модулей эндпоинтов: вызывать не нужно, `HttpCore` уже это делает.
 */
export function createApiError(
  status: number,
  url: string,
  body: string,
  detail?: string,
  retryAfter?: string,
): InfobusApiError {
  if (detail !== undefined) {
    return new InfobusApiError({ status, url, body, detail, retryAfter });
  }

  let code: number | undefined;
  let parsedDetail: string | undefined;
  const trimmed = body.trim();

  if (trimmed.length > 0) {
    try {
      const parsed: unknown = JSON.parse(trimmed);
      if (isRecord(parsed)) {
        if (typeof parsed['code'] === 'number') {
          code = parsed['code'];
        }
        if (typeof parsed['error'] === 'string' && parsed['error'].length > 0) {
          parsedDetail = parsed['error'];
        }
      } else {
        parsedDetail = truncate(trimmed);
      }
    } catch {
      // не JSON: ровно так выглядит "404 page not found" и HTML от nginx
      parsedDetail = truncate(trimmed);
    }
  }

  return new InfobusApiError({ status, url, body, code, detail: parsedDetail, retryAfter });
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function truncate(text: string): string {
  return text.length > MAX_DETAIL_LENGTH ? `${text.slice(0, MAX_DETAIL_LENGTH)}…` : text;
}
