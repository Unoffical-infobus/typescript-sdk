/**
 * Точка входа пакета.
 *
 * Наружу уходят: клиент с методами на все эндпоинты, транспорт, конфиг,
 * ошибки, доменные типы и утилиты для разбора ответов. Функции из
 * `src/api/*` не реэкспортируются: их место — за методами клиента.
 */
export { InfobusClient } from './client';
export { HttpCore } from './core';
export { createCache, DEFAULT_CACHE_METHODS } from './cache';
export type { CacheConfig, CacheOptions, TtlCache } from './cache';
export { createRetryPolicy, DEFAULT_RETRY_STATUSES, withRetry } from './retry';
export type { RetryConfig, RetryJitter, RetryOptions, RetryPolicy } from './retry';
export type {
  ErrorHookInfo,
  FetchLike,
  FetchRequestInit,
  FetchResponseLike,
  InfobusConfig,
  QueryValue,
  RequestHookInfo,
  RequestHooks,
  ResponseHookInfo,
} from './core';
export { InfobusError, InfobusApiError, InfobusParseError } from './errors';
export type { InfobusApiErrorInit } from './errors';
export type { Paginated, TimetableUrlParams } from './api/tools';
export { parseLocation, formatLocation } from './utils/location';
export type { LocationPoint } from './utils/location';
export { formatPrediction, formatLastSync, formatLastSyncIso } from './utils/time';
export { parseProperties, getMessage } from './utils/properties';
export type * from './types';
