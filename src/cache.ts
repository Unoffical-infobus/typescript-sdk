/**
 * Маленький TTL-кэш в памяти и политика того, какие ответы клиента можно в него
 * класть.
 *
 * Модуль ни от чего не зависит: ни `HttpCore`, ни `InfobusClient` ему не нужны,
 * часы инжектируются. Поэтому его же можно взять снаружи, если хочется
 * закэшировать что-то своё.
 */

/** Настройки кэша ответов — поле `InfobusConfig.cache`. */
export interface CacheConfig {
  /** Сколько миллисекунд ответ считается свежим. По умолчанию 10 минут. */
  ttlMs?: number;
  /** Максимум записей; при переполнении вытесняется самая давно использованная. По умолчанию 100. */
  maxEntries?: number;
  /**
   * Какие методы кэшировать. По умолчанию — все справочные, см.
   * {@link DEFAULT_CACHE_METHODS}.
   */
  methods?: readonly string[];
}

/** Настройки самого кэша: политика и часы. */
export interface CacheOptions {
  /** Время жизни записи в миллисекундах. По умолчанию 10 минут, `Infinity` — не протухает. */
  ttlMs?: number;
  /** Максимум записей. По умолчанию 100, минимум 1. */
  maxEntries?: number;
  /** Источник времени в миллисекундах. По умолчанию `Date.now`; в тестах подменяется. */
  now?: () => number;
}

/** Кэш с временем жизни записи и вытеснением по LRU. */
export interface TtlCache<T> {
  /** Свежее значение или `undefined`. Просроченная запись удаляется и не возвращается. */
  get(key: string): T | undefined;
  /** Положить значение; ключ перезаписывается, просроченные записи вычищаются. */
  set(key: string, value: T): void;
  /** Удалить запись. `true`, если запись была. */
  delete(key: string): boolean;
  /** Удалить всё. */
  clear(): void;
  /** Сколько свежих записей лежит сейчас (просроченные не считаются). */
  readonly size: number;
}

/**
 * Методы, которые кэшируются, если в конфиге не перечислены другие.
 *
 * Это справочники и долгоживущие данные: страны, города, маршруты, каталог
 * остановок, языковые бандлы. Они меняются раз в дни или недели, а весят от
 * десятков килобайт до сотен, поэтому повторный поход за ними — чистая трата
 * трафика.
 */
export const DEFAULT_CACHE_METHODS: readonly string[] = [
  'countries',
  'cities',
  'allCities',
  'city',
  'routes',
  'stationCatalog',
  'messages',
  'messagesParsed',
];

/**
 * Пересекает запрошенные методы с {@link DEFAULT_CACHE_METHODS}.
 *
 * Живые методы (`busses`, `prediction`, `routesAtStation`, `busAmounts`,
 * `routeAmount`, `findPath`, `closedRoads`, `transportTypes`) сюда попасть не
 * могут, даже если их явно перечислили в конфиге: кэш отдавал бы вчерашнее
 * положение бортов, и это выглядело бы как рабочий, но врущий трекер.
 *
 * @param methods методы из конфига; `undefined` — брать все справочные
 */
export function resolveCacheMethods(methods?: readonly string[]): ReadonlySet<string> {
  if (methods === undefined) {
    return new Set(DEFAULT_CACHE_METHODS);
  }

  const allowed = new Set(DEFAULT_CACHE_METHODS);
  const chosen = new Set<string>();
  for (const method of methods) {
    if (allowed.has(method)) {
      chosen.add(method);
    }
  }
  return chosen;
}

/** Время жизни по умолчанию: десять минут. */
const DEFAULT_TTL_MS = 10 * 60_000;

/** Сколько записей держим по умолчанию. */
const DEFAULT_MAX_ENTRIES = 100;

interface Entry<T> {
  value: T;
  storedAt: number;
}

/**
 * Создаёт кэш с TTL и LRU-вытеснением.
 *
 * Ключ и значение — на совести вызывающего: кэш не сериализует и не копирует
 * ничего, только хранит ссылку. Внутри `Map`: порядок вставки даёт порядок
 * использования, поэтому `get` переставляет запись в конец, а вытесняется первая.
 *
 * ```ts
 * let clock = 0;
 * const cache = createCache<number>({ ttlMs: 1000, now: () => clock });
 * cache.set('a', 1);
 * clock = 1500;
 * cache.get('a'); // undefined — протухло
 * ```
 *
 * @param options время жизни, размер и часы
 */
export function createCache<T>(options: CacheOptions = {}): TtlCache<T> {
  const ttlMs = options.ttlMs ?? DEFAULT_TTL_MS;
  if (typeof ttlMs !== 'number' || Number.isNaN(ttlMs) || ttlMs < 0) {
    throw new TypeError(`ttlMs must be a non-negative number, got ${String(options.ttlMs)}`);
  }

  const maxEntries = options.maxEntries ?? DEFAULT_MAX_ENTRIES;
  if (!Number.isInteger(maxEntries) || maxEntries < 1) {
    throw new TypeError(`maxEntries must be a positive integer, got ${String(options.maxEntries)}`);
  }

  const now = options.now ?? Date.now;
  const entries = new Map<string, Entry<T>>();

  const expired = (entry: Entry<T>, at: number): boolean => at - entry.storedAt >= ttlMs;

  // порядок в Map — это и есть LRU: чистим всё, что протухло, от старых к новым
  const sweep = (at: number): void => {
    for (const [key, entry] of entries) {
      if (expired(entry, at)) {
        entries.delete(key);
      }
    }
  };

  return {
    get(key: string): T | undefined {
      const entry = entries.get(key);
      if (entry === undefined) {
        return undefined;
      }
      if (expired(entry, now())) {
        entries.delete(key);
        return undefined;
      }
      // касание = запись в конец, чтобы вытеснялась действительно самая старая
      entries.delete(key);
      entries.set(key, entry);
      return entry.value;
    },

    set(key: string, value: T): void {
      const at = now();
      sweep(at);
      entries.delete(key);
      entries.set(key, { value, storedAt: at });

      while (entries.size > maxEntries) {
        const oldest = entries.keys().next();
        if (oldest.done === true) {
          break;
        }
        entries.delete(oldest.value);
      }
    },

    delete(key: string): boolean {
      return entries.delete(key);
    },

    clear(): void {
      entries.clear();
    },

    get size(): number {
      sweep(now());
      return entries.size;
    },
  };
}
