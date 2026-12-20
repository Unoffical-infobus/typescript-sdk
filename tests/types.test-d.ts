/**
 * Компиляционные тесты публичного API.
 *
 * Файл не выполняется: `vitest --typecheck` гоняет по нему `tsc --noEmit` и падает
 * на любой ошибке типа. Смысл — заметить поломку контракта на ревью, а не у
 * пользователя: если метод начнёт возвращать не то, `toEqualTypeOf` покраснеет,
 * а `@ts-expect-error` без ошибки сам станет ошибкой.
 *
 * Импортируем из `src`, а не из `dist`: проверяем исходники до сборки, иначе
 * тип-тест зависел бы от порядка шагов в CI.
 */

import { describe, expectTypeOf, test } from 'vitest';

import {
  DEFAULT_CACHE_METHODS,
  DEFAULT_RETRY_STATUSES,
  HttpCore,
  InfobusApiError,
  InfobusClient,
  createCache,
  createRetryPolicy,
  formatPrediction,
  parseLocation,
  parseProperties,
  withRetry,
} from '../src';
import type {
  CacheConfig,
  CityDetail,
  ErrorHookInfo,
  FetchLike,
  InfobusConfig,
  InfobusError,
  InfobusParseError,
  Lang,
  LocationPoint,
  PathOption,
  Prediction,
  RequestHookInfo,
  RequestHooks,
  ResponseHookInfo,
  RetryConfig,
  RetryJitter,
  RetryPolicy,
  StationRouteId,
  TimetableUrlParams,
  TtlCache,
} from '../src';
import { withContracts } from '../src/contracts';

const client = new InfobusClient();

describe('конфиг клиента', () => {
  test('пустой конструктор и полный конфиг компилируются', () => {
    expectTypeOf(client).toEqualTypeOf<InfobusClient>();

    const fetchImpl: FetchLike = async () => ({ ok: true, status: 200, text: async () => '[]' });
    const full: InfobusConfig = {
      baseUrl: 'https://infobus.kz',
      timeoutMs: 15_000,
      lang: 'kk',
      fetch: fetchImpl,
      cache: { ttlMs: 60_000, maxEntries: 10, methods: ['routes'] },
    };

    expectTypeOf(full).toEqualTypeOf<InfobusConfig>();
    expectTypeOf(new InfobusClient(full)).toEqualTypeOf<InfobusClient>();

    const noCache: InfobusConfig = { cache: false };
    expectTypeOf(noCache.cache).toEqualTypeOf<CacheConfig | false | undefined>();
  });

  test('неверные значения полей не принимаются', () => {
    // @ts-expect-error lang — только ru, kk или en
    new InfobusClient({ lang: 'de' });

    // @ts-expect-error timeoutMs — миллисекунды числом, а не строкой
    new InfobusClient({ timeoutMs: '15000' });

    // @ts-expect-error кэш выключается значением false, а не строкой
    new InfobusClient({ cache: 'off' });

    // @ts-expect-error retry — либо конфиг повторов, либо false, но не строка
    new InfobusClient({ retry: 'on' });

    // @ts-expect-error fetch — функция, а не объект Response
    new InfobusClient({ fetch: { ok: true } });
  });
});

describe('типы возврата методов', () => {
  test('обещания совпадают с сигнатурами', () => {
    expectTypeOf(client.allCities()).toEqualTypeOf<Promise<CityDetail[]>>();
    expectTypeOf(client.city(6)).toEqualTypeOf<Promise<CityDetail>>();
    expectTypeOf(client.prediction(6, 472)).toEqualTypeOf<Promise<Prediction[]>>();
    expectTypeOf(client.routesAtStation(6, 472)).toEqualTypeOf<Promise<StationRouteId[] | null>>();
    expectTypeOf(client.routeAmount(6)).toEqualTypeOf<Promise<number>>();
    expectTypeOf(client.messages()).toEqualTypeOf<Promise<string>>();
    expectTypeOf(client.messagesParsed('en')).toEqualTypeOf<Promise<Record<string, string>>>();
  });

  test('timetableUrl — строка, а не промис', () => {
    const params: TimetableUrlParams = {
      cityId: 6,
      stationId: 472,
      directionForward: true,
      stationName: 'Мясокомбинат',
    };

    expectTypeOf(client.timetableUrl(params)).toEqualTypeOf<string>();
    expectTypeOf(client.timetableUrl(params)).not.toEqualTypeOf<Promise<string>>();
  });

  test('статистика отправляется без результата', () => {
    expectTypeOf(client.sendRouteView({ cid: 6, rid: 15, rn: '1 - ТЛЦ', t: 'web' })).toEqualTypeOf<
      Promise<void>
    >();
    expectTypeOf(client.sendStationView({ cid: 6, sid: 472, sn: 'Табло', t: 'web' })).toEqualTypeOf<
      Promise<void>
    >();
  });
});

describe('язык и координаты', () => {
  test('lang ограничен тремя значениями', () => {
    expectTypeOf<Lang>().toEqualTypeOf<'ru' | 'kk' | 'en'>();

    // @ts-expect-error вне объявленного набора языков
    client.countries('de');
  });

  test('findPath ждёт { lat, lng }, а не { lon, lat }', () => {
    expectTypeOf(
      client.findPath(6, { lat: 50.41, lng: 80.25 }, { lat: 50.45, lng: 80.22 }),
    ).toEqualTypeOf<Promise<PathOption[]>>();

    // @ts-expect-error у LocationPoint нет поля lon
    client.findPath(6, { lat: 50.41, lon: 80.25 }, { lat: 50.45, lng: 80.22 });
  });
});

describe('ошибки', () => {
  test('InfobusApiError несёт детали ответа', () => {
    const error = new InfobusApiError({
      status: 503,
      url: 'https://infobus.kz/cities/6/routes',
      body: '{}',
      code: 503,
      detail: 'service unavailable',
      retryAfter: '120',
    });

    expectTypeOf(error.status).toEqualTypeOf<number>();
    expectTypeOf(error.code).toEqualTypeOf<number | undefined>();
    expectTypeOf(error.detail).toEqualTypeOf<string | undefined>();
    expectTypeOf(error.url).toEqualTypeOf<string>();
    expectTypeOf(error.body).toEqualTypeOf<string>();
    expectTypeOf(error.retryAfter).toEqualTypeOf<string | undefined>();
    expectTypeOf(error).toExtend<InfobusError>();

    // @ts-expect-error url обязателен: без него непонятно, что упало
    new InfobusApiError({ status: 500, body: '' });
  });

  test('иерархия сводится к одному instanceof', () => {
    expectTypeOf<InfobusError>().toExtend<Error>();
    expectTypeOf<InfobusApiError>().toExtend<InfobusError>();
    expectTypeOf<InfobusParseError>().toExtend<InfobusError>();
  });
});

describe('повторы', () => {
  test('конфиг повторов принимается в InfobusConfig', () => {
    const config: InfobusConfig = {
      retry: { retries: 2, baseDelayMs: 100, maxDelayMs: 1_000, factor: 2, jitter: 'equal' },
    };

    expectTypeOf(config.retry).toEqualTypeOf<RetryConfig | false | undefined>();
    expectTypeOf(new InfobusClient(config)).toEqualTypeOf<InfobusClient>();

    const disabled: InfobusConfig = { retry: false };
    expectTypeOf(disabled.retry).toEqualTypeOf<RetryConfig | false | undefined>();
  });

  test('jitter ограничен тремя значениями', () => {
    expectTypeOf<RetryJitter>().toEqualTypeOf<'none' | 'full' | 'equal'>();

    // @ts-expect-error jitter — только none, full или equal
    new InfobusClient({ retry: { jitter: 'nope' } });
  });

  test('политика и обёртка сохраняют тип промиса', () => {
    const policy = createRetryPolicy({ retries: 1 });

    expectTypeOf(policy).toEqualTypeOf<RetryPolicy>();
    expectTypeOf(policy.retries).toEqualTypeOf<number>();
    expectTypeOf(policy.run(async () => 42)).toEqualTypeOf<Promise<number>>();
    expectTypeOf(withRetry(async () => 'ok', { retries: 1 })).toEqualTypeOf<Promise<string>>();
    expectTypeOf(DEFAULT_RETRY_STATUSES).toEqualTypeOf<readonly number[]>();

    // @ts-expect-error retries — целое число, а не строка
    withRetry(async () => 1, { retries: '2' });
  });
});

describe('утилиты', () => {
  test('формы возврата', () => {
    expectTypeOf(parseLocation('80.26137 50.36656')).toEqualTypeOf<LocationPoint[]>();
    expectTypeOf(formatPrediction(35)).toEqualTypeOf<string>();
    expectTypeOf(parseProperties('ArrivalPoint = Пункт')).toEqualTypeOf<Record<string, string>>();
  });
});

describe('серверные имена полей', () => {
  test('Prediction говорит на языке сервера', () => {
    const row: Prediction = {
      routeId: 15,
      stationId: 472,
      prediction: 42,
      distance: 350,
      avgSpeed: 24,
      speed: -1,
      reverse: false,
      mainPrediction: true,
      generatedTime: 1_765_000_000_000,
      messageTime: 1_765_000_000_000,
      busIMEI: '868324034567890',
    };

    expectTypeOf(row.busIMEI).toEqualTypeOf<string>();
    expectTypeOf(row.mainPrediction).toEqualTypeOf<boolean>();
    expectTypeOf(row.generatedTime).toEqualTypeOf<number>();
    expectTypeOf(row).toHaveProperty('messageTime');

    // @ts-expect-error серверное имя — busIMEI; camelCase-алиаса нет
    void row.busImei;
  });

  test('лишнее поле в объекте ответа не проходит', () => {
    const row: Prediction = {
      routeId: 15,
      stationId: 472,
      prediction: 42,
      distance: 350,
      avgSpeed: 24,
      speed: -1,
      reverse: false,
      mainPrediction: true,
      generatedTime: 1_765_000_000_000,
      messageTime: 1_765_000_000_000,
      busIMEI: '868324034567890',
      // @ts-expect-error snake_case-варианта сервер тоже не отдаёт
      bus_imei: '868324034567890',
    };

    expectTypeOf(row.busIMEI).toEqualTypeOf<string>();
  });
});

describe('кэш', () => {
  test('createCache отдаёт TtlCache с типом значения', () => {
    const cache = createCache<number>({ ttlMs: 1_000, maxEntries: 2 });

    expectTypeOf(cache).toEqualTypeOf<TtlCache<number>>();
    expectTypeOf(cache.get('routes')).toEqualTypeOf<number | undefined>();
    expectTypeOf(cache.size).toEqualTypeOf<number>();
    expectTypeOf(DEFAULT_CACHE_METHODS).toEqualTypeOf<readonly string[]>();

    // @ts-expect-error ttlMs — число миллисекунд
    createCache({ ttlMs: 'soon' });
  });
});

describe('транспорт', () => {
  test('HttpCore доступен напрямую', () => {
    const core = new HttpCore({ timeoutMs: 0 });

    expectTypeOf(core.url('/cities', { lang: 'ru' })).toEqualTypeOf<string>();
    expectTypeOf(core.get<number>('/cities/6/routeamount')).toEqualTypeOf<Promise<number>>();
    expectTypeOf(core.getText('/bundle/Messages_ru.properties')).toEqualTypeOf<Promise<string>>();
    expectTypeOf(core.config.lang).toEqualTypeOf<Lang>();
  });
});

describe('контракты', () => {
  test('withContracts возвращает того же клиента', () => {
    const wrapped = withContracts(client, {
      mode: 'warn',
      onViolation: () => undefined,
      only: ['prediction'],
      skip: ['messages'],
    });

    expectTypeOf(wrapped).toEqualTypeOf<InfobusClient>();
    expectTypeOf(withContracts).returns.toEqualTypeOf<InfobusClient>();
    expectTypeOf(withContracts).parameter(0).toEqualTypeOf<InfobusClient>();

    // @ts-expect-error режимы: strict, warn, silent, audit, off
    withContracts(client, { mode: 'nope' });
  });
});

describe('хуки запроса', () => {
  test('конфиг хуков принимается в InfobusConfig', () => {
    const config: InfobusConfig = {
      hooks: {
        onRequest: ({ method, url, attempt }) => {
          expectTypeOf(method).toEqualTypeOf<string>();
          expectTypeOf(url).toEqualTypeOf<string>();
          expectTypeOf(attempt).toEqualTypeOf<number>();
        },
        onResponse: ({ status, durationMs, cached }) => {
          expectTypeOf(status).toEqualTypeOf<number>();
          expectTypeOf(durationMs).toEqualTypeOf<number>();
          expectTypeOf(cached).toEqualTypeOf<boolean>();
        },
        onError: ({ error, durationMs }) => {
          expectTypeOf(error).toEqualTypeOf<unknown>();
          expectTypeOf(durationMs).toEqualTypeOf<number>();
        },
      },
    };

    expectTypeOf(config.hooks).toEqualTypeOf<RequestHooks | undefined>();
    expectTypeOf(new InfobusClient(config)).toEqualTypeOf<InfobusClient>();
  });

  test('события несут общий набор полей', () => {
    expectTypeOf<ResponseHookInfo>().toExtend<RequestHookInfo>();
    expectTypeOf<ErrorHookInfo>().toExtend<RequestHookInfo>();

    // @ts-expect-error номер попытки считает клиент, подставить свой нельзя
    const hooks: RequestHooks = { onRequest: ({ attempt: _attempt }: { attempt: string }) => {} };
    expectTypeOf(hooks).toEqualTypeOf<RequestHooks>();
  });
});
