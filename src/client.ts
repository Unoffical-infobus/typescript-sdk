import type { Amounts } from './types/amounts';
import type { ClosedRoad, TransportType } from './types/closedroads';
import type { City, CityDetail, Country } from './types/geo';
import type { PathOption } from './types/path';
import type { Prediction } from './types/prediction';
import type { Route } from './types/routes';
import type { CityStation, Station, StationRouteId } from './types/stations';
import type { RouteViewStat, StationViewStat } from './types/stats';
import type { Bus } from './types/telemetry';
import type { LocationPoint } from './utils/location';

import { getCities, getCity, getCountries, getAllCities } from './api/geo';
import { getMessages, getMessagesParsed } from './api/i18n';
import { findPath } from './api/path';
import { getPrediction } from './api/prediction';
import { getRoutes } from './api/routes';
import { getRouteStations, getRoutesAtStation, getStationCatalog } from './api/stations';
import { sendRouteView, sendStationView } from './api/stats';
import { getBusAmounts, getBusses, getRouteAmount } from './api/telemetry';
import { getClosedRoads, getTransportTypes, timetableUrl } from './api/tools';
import type { Paginated, TimetableUrlParams } from './api/tools';
import { HttpCore } from './core';
import type { InfobusConfig, Lang } from './core';
import { createCache, resolveCacheMethods } from './cache';
import type { TtlCache } from './cache';

/**
 * Клиент публичного API infobus.kz.
 *
 * Методы повторяют эндпоинты один к одному и делегируют в `src/api/*`:
 * нормализации полей здесь нет — что сервер ответил, то и вернулось. Кэш
 * ответов и повторы опциональны: включаются через `cache` и `retry` в конфиге и
 * по умолчанию выключены, так что поведение не меняется.
 *
 * Язык резолвится одинаково во всех методах: явный аргумент `lang`, а если его
 * нет — `core.config.lang`. Сервер `?lang=` у JSON-путей игнорирует (реально
 * переводится только `/bundle/Messages_{lang}.properties`), но клиент шлёт
 * согласованный запрос всегда: поведение предсказуемо, а URL совпадает с
 * документацией.
 *
 * Ошибки не заворачиваются: `InfobusApiError` на не-2xx, `InfobusError` на
 * сеть и таймаут, `InfobusParseError` на битый JSON.
 */
export class InfobusClient {
  /** Транспорт: URL, таймауты, разбор ошибок. */
  readonly core: HttpCore;

  /** `null`, когда кэш выключен: тогда вызовы идут мимо него. */
  private readonly responseCache: TtlCache<CachedResponse> | null;
  /** Методы, которые реально кэшируются: пересечение конфига с политикой. */
  private readonly cacheMethods: ReadonlySet<string>;

  constructor(config?: InfobusConfig) {
    this.core = new HttpCore(config);
    const cache = config?.cache;
    this.responseCache =
      cache === undefined || cache === false
        ? null
        : createCache<CachedResponse>({ ttlMs: cache.ttlMs, maxEntries: cache.maxEntries });
    this.cacheMethods = resolveCacheMethods(cache === false ? [] : cache?.methods);
  }

  /**
   * Страны сервиса — `GET /api/countries`.
   *
   * Четыре записи, пагинации нет. Запись `id: 4` — служебный раздел
   * «Организации», а не страна: в селекторе стран её обычно скрывают.
   *
   * @param lang язык запроса; по умолчанию `core.config.lang`; на ответ не влияет
   */
  countries(lang?: Lang): Promise<Country[]> {
    const resolved = this.resolveLang(lang);
    return this.cached('countries', [resolved], () => getCountries(this.core, resolved));
  }

  /**
   * Города страны — `GET /api/countries/{countryId}/cities`.
   *
   * Неизвестная страна отвечает пустым массивом, а не `404`. Порядок не
   * гарантирован — сортируйте на клиенте. Если нужны сразу все города,
   * дешевле {@link allCities}: один запрос вместо четырёх.
   *
   * @param countryId идентификатор страны из {@link countries}
   * @param lang язык запроса; по умолчанию `core.config.lang`; на ответ не влияет
   */
  cities(countryId: number, lang?: Lang): Promise<City[]> {
    const resolved = this.resolveLang(lang);
    return this.cached('cities', [countryId, resolved], () =>
      getCities(this.core, countryId, resolved),
    );
  }

  /**
   * Все города сервиса одним запросом — `GET /cities`.
   *
   * Замена цепочке «страны → города страны». Список меняется редко: с
   * включённым `cache` он живёт в кэше, без кэша держите его в памяти сами.
   * `message` — баннер города, может содержать HTML — вставляйте как разметку,
   * без исполнения скриптов.
   *
   * @param lang язык запроса; по умолчанию `core.config.lang`; на ответ не влияет
   */
  allCities(lang?: Lang): Promise<CityDetail[]> {
    const resolved = this.resolveLang(lang);
    return this.cached('allCities', [resolved], () => getAllCities(this.core, resolved));
  }

  /**
   * Детали города — `GET /cities/{cityId}`.
   *
   * Всё для инициализации карты: центр (`lat`/`lon`), `mapZoom`, слои
   * `mapLayers` и баннер `message`. Несуществующий город — `404`. Баннер
   * `displayMessage` может меняться от запроса к запросу, поэтому с включённым
   * кэшем он отстаёт на `ttlMs`.
   *
   * @param cityId идентификатор города
   * @param lang язык запроса; по умолчанию `core.config.lang`; на ответ не влияет
   */
  city(cityId: number, lang?: Lang): Promise<CityDetail> {
    const resolved = this.resolveLang(lang);
    return this.cached('city', [cityId, resolved], () => getCity(this.core, cityId, resolved));
  }

  /**
   * Маршруты города — `GET /cities/{cityId}/routes`.
   *
   * Самый тяжёлый ответ API: в каждой записи лежит вся нитка `location`,
   * поэтому сотни килобайт на город. Возьмите один раз — или включите `cache`,
   * он ровно для таких ответов, — и держите в памяти; живое положение бортов —
   * это {@link busses}, а не этот список.
   *
   * `routeNumber` — строка (`"1"`, `"А-Ш"`), к числу не приводить.
   * `busreportRouteId` — ключ для {@link routeStations}, {@link busses},
   * {@link prediction} и статистики; поле `id` внутреннее и в путях не
   * встречается. `location` — пары `lon lat` без WKT, разбирайте
   * `parseLocation`.
   *
   * @param cityId идентификатор города
   * @param lang язык запроса; по умолчанию `core.config.lang`; на ответ не влияет
   */
  routes(cityId: number, lang?: Lang): Promise<Route[]> {
    const resolved = this.resolveLang(lang);
    return this.cached('routes', [cityId, resolved], () => getRoutes(this.core, cityId, resolved));
  }

  /**
   * Остановки маршрута — `GET /cities/{cityId}/routes/{routeId}/stations`.
   *
   * Прямое и обратное направления склеены в один массив: делите по
   * `directionForward`, а не пополам — половины бывают разной длины.
   * Одна остановка встречается дважды с тем же `id`, но разным
   * `sequenceNumber`: это направления кольца, а не дубли.
   *
   * Список статичен в течение дня — кэшируйте по `{cityId}/{routeId}`.
   * Несуществующий маршрут отвечает пустым массивом.
   *
   * @param cityId идентификатор города
   * @param routeId `busreportRouteId` маршрута, а не `routeNumber`
   * @param lang язык запроса; по умолчанию `core.config.lang`; на ответ не влияет
   */
  routeStations(cityId: number, routeId: number, lang?: Lang): Promise<Station[]> {
    return getRouteStations(this.core, cityId, routeId, this.resolveLang(lang));
  }

  /**
   * Каталог остановок города — `GET /cities/{cityId}/stations`.
   *
   * От сотен до тысяч записей: серверного поиска нет, качайте один раз и
   * фильтруйте локально. `lat`/`lon` бывают `0`/`0` — координат нет;
   * `id` уникален только внутри города, ключ — `{cityId}/{stationId}`;
   * `name` не нормализован — `trim()` перед поиском.
   *
   * @param cityId идентификатор города
   * @param lang язык запроса; по умолчанию `core.config.lang`; на ответ не влияет
   */
  stationCatalog(cityId: number, lang?: Lang): Promise<CityStation[]> {
    const resolved = this.resolveLang(lang);
    return this.cached('stationCatalog', [cityId, resolved], () =>
      getStationCatalog(this.core, cityId, resolved),
    );
  }

  /**
   * Маршруты через остановку — `GET /cities/{cityId}/stations/{stationId}/routesatstation`.
   *
   * Возвращает плоский массив `busreportRouteId` — номера и названия берите из
   * закэшированного {@link routes}. Для несуществующей остановки или города
   * сервер отдаёт `null`, и это не то же самое, что `[]` (остановка есть,
   * маршрутов нет): проверяйте `Array.isArray()` перед итерацией.
   *
   * Направления не различаются, порядок не гарантирован. `lang` эндпоинт не
   * принимает — в ответе нет ни одной строки.
   *
   * @param cityId идентификатор города
   * @param stationId идентификатор остановки внутри города
   */
  routesAtStation(cityId: number, stationId: number): Promise<StationRouteId[] | null> {
    return getRoutesAtStation(this.core, cityId, stationId);
  }

  /**
   * Борта на маршруте — `GET /cities/{cityId}/routes/{routeId}/busses`.
   *
   * Единственный эндпоинт живого трекинга: опрашивайте раз в 10–15 секунд.
   * `lat: 0` вместе с `lon: 0` — отсутствие GPS-фикса, а не точка в океане;
   * `filling` чаще `null`; `offline: false` при `speed: 0` — норма (борт в
   * пробке). Пустой массив — норма. `lang` не принимает.
   *
   * @param cityId идентификатор города
   * @param routeId `busreportRouteId` маршрута
   */
  busses(cityId: number, routeId: number): Promise<Bus[]> {
    return getBusses(this.core, cityId, routeId);
  }

  /**
   * Количество маршрутов города — `GET /cities/{cityId}/routeamount`.
   *
   * Тело — голое число (`45`), не объект. Неизвестный город отвечает `0` —
   * это не ошибка. Отдельный запрос нужен только там, где тяжёлый
   * {@link routes} ещё не загружен. `lang` не принимает.
   *
   * @param cityId идентификатор города
   */
  routeAmount(cityId: number): Promise<number> {
    return getRouteAmount(this.core, cityId);
  }

  /**
   * Счётчики бортов города — `GET /cities/{cityId}/busamounts`.
   *
   * `lastSyncAt` — unix-**секунды**, не миллисекунды: переводите через
   * `formatLastSync`, иначе получите 1970 год. Бортов «вне маршрута» сервер не
   * отдаёт — это `total - onRoute`. `lang` не принимает.
   *
   * @param cityId идентификатор города
   */
  busAmounts(cityId: number): Promise<Amounts> {
    return getBusAmounts(this.core, cityId);
  }

  /**
   * Прогноз прибытия на остановку — `GET /cities/{cityId}/stations/{stationId}/prediction`.
   *
   * По строке на борт: `prediction` — секунды до прибытия (длительность, не
   * метка времени), `distance` — метры, `avgSpeed`/`speed` — км/ч, где `-1`
   * значит «неизвестна». `[]` при `200` — норма (ночь, маршруты не работают):
   * это заглушка «движение завершено», а не спиннер. `lang` не принимает.
   *
   * @param cityId идентификатор города
   * @param stationId идентификатор остановки внутри города
   */
  prediction(cityId: number, stationId: number): Promise<Prediction[]> {
    return getPrediction(this.core, cityId, stationId);
  }

  /**
   * Варианты проезда — `GET /cities/{cityId}/pathsbwpoints`.
   *
   * Каждый вариант — цепочка шагов; имена query-параметров на стороне сервера
   * строгие (`sourceLat`, `sourceLng`, `targetLat`, `targetLng`, где `lng`, а
   * не `lon`). Координаты проверяются до сети: `NaN` или выход за диапазон —
   * `InfobusError`, запрос не уходит. Пустой массив — «путь не проложен», а не
   * ошибка; варианты не отсортированы по «лучшести». `lang` не принимает.
   *
   * @param cityId идентификатор города
   * @param from точка отправления, `{ lat, lng }` в градусах
   * @param to точка назначения, `{ lat, lng }` в градусах
   */
  findPath(cityId: number, from: LocationPoint, to: LocationPoint): Promise<PathOption[]> {
    return findPath(this.core, cityId, from, to);
  }

  /**
   * Событие «открыли карточку маршрута» — `POST /statistic/add`.
   *
   * Fire-and-forget: сервер отвечает `{}`, ответ ни на что не влияет —
   * вызывайте без `await` в обработчике UI и не ретрайте. `t` всегда `web`.
   * Кривой `cid`/`rid` отсекается до сети (`InfobusError`), чтобы не слать
   * форму с `NaN`. Включённый `retry` этот метод не трогает: POST статистики
   * не идемпотентен, повтор добавит событие дважды.
   *
   * @param input поля события; `t` игнорируется и всегда уходит как `web`
   */
  sendRouteView(input: RouteViewStat): Promise<void> {
    return sendRouteView(this.core, input);
  }

  /**
   * Событие «кликнули по остановке» — `POST /statistic/add`.
   *
   * Та же fire-and-forget семантика, что у {@link sendRouteView}; поля —
   * `cid`/`sid`/`sn`, где `sn` — имя остановки как есть.
   *
   * @param input поля события; `t` игнорируется и всегда уходит как `web`
   */
  sendStationView(input: StationViewStat): Promise<void> {
    return sendStationView(this.core, input);
  }

  /**
   * Сырой языковой бандл — `GET /bundle/Messages_{lang}.properties`.
   *
   * Текст как есть: `\uXXXX` остаются эскейпами. Доступны `ru`, `kk`, `en`,
   * другой суффикс — `404`. Кэш-бастер `?_=<ms>` не добавляется: сервер его
   * игнорирует, а `fetch` живёт по HTTP-заголовкам.
   *
   * @param lang язык бандла; по умолчанию `core.config.lang`
   */
  messages(lang?: Lang): Promise<string> {
    const resolved = this.resolveLang(lang);
    return this.cached('messages', [resolved], () => getMessages(this.core, resolved));
  }

  /**
   * Разобранный языковой бандл — тот же файл плюс `parseProperties`.
   *
   * Набор ключей принадлежит вендору и меняется с релизами его клиента,
   * поэтому тип — `Record<string, string>`; безопасное чтение — `getMessage`.
   *
   * @param lang язык бандла; по умолчанию `core.config.lang`
   */
  messagesParsed(lang?: Lang): Promise<Record<string, string>> {
    const resolved = this.resolveLang(lang);
    return this.cached('messagesParsed', [resolved], () => getMessagesParsed(this.core, resolved));
  }

  /**
   * Ссылка на HTML-табло — `GET {serviceURL}/timetable/?…`.
   *
   * Это URL страницы, а не JSON: таблицу рисует браузер, дёргая
   * `routesatstation` и `prediction`. Для программы берите эти два эндпоинта
   * напрямую; ссылка нужна как кнопка «открыть оригинал».
   *
   * `stationName` кодируется автоматически, но HTML-экранирования нет —
   * передавайте только имена из API, не пользовательский ввод.
   *
   * @param params параметры остановки; `serviceURL` по умолчанию `https://infobus.kz`
   * @returns абсолютный URL страницы табло
   */
  timetableUrl(params: TimetableUrlParams): string {
    return timetableUrl(params);
  }

  /**
   * Закрытые участки дорог города — `GET /closedroads/cr/api/v1/roads/`.
   *
   * @experimental С 2026-10-12 сервис отвечает `404` на все пути; сейчас это
   * `InfobusApiError` с HTML от nginx. Форма ответа восстановлена по коду
   * веб-клиента, то есть это гипотеза. Пагинация DRF: идите по абсолютному
   * `next`, пока он не станет `null`.
   *
   * @param cityId идентификатор города для фильтра `city`
   */
  closedRoads(cityId: number): Promise<Paginated<ClosedRoad>> {
    return getClosedRoads(this.core, cityId);
  }

  /**
   * Справочник видов транспорта для легенды —
   * `GET /closedroads/cr/api/v1/transport-types/`.
   *
   * @experimental С 2026-10-12 сервис отвечает `404`; форма восстановлена по
   * коду веб-клиента. Загружайте до {@link closedRoads}: `ttype` записи
   * ссылается на эти типы.
   */
  transportTypes(): Promise<Paginated<TransportType>> {
    return getTransportTypes(this.core);
  }

  /**
   * Очищает кэш ответов.
   *
   * Пригодится, когда справочники поменялись у вас на глазах (новый маршрут,
   * правка баннера), а ждать TTL не хочется. Кэш выключен — ничего не делает.
   */
  clearCache(): void {
    this.responseCache?.clear();
  }

  /**
   * Сколько свежих ответов сейчас лежит в кэше.
   *
   * Кэш выключен — `{ size: 0 }`, так что метод можно звать, не проверяя
   * конфиг. Внутренности кэша наружу не отдаются: он живёт ровно столько,
   * сколько живёт клиент.
   */
  cacheStats(): { size: number } {
    return { size: this.responseCache?.size ?? 0 };
  }

  /**
   * Единое правило языка: явный аргумент важнее конфига.
   *
   * Отдельный метод, чтобы дефолт жил в одном месте и не разъезжался между
   * эндпоинтами.
   */
  private resolveLang(lang?: Lang): Lang {
    return lang ?? this.core.config.lang;
  }

  /**
   * Отдаёт ответ из кэша или грузит его и кладёт в кэш.
   *
   * Ключ — имя метода плюс аргументы (после резолва языка), поэтому
   * `countries('ru')` и `countries('kk')` — разные записи. Ошибки не кэшируются:
   * сеть могла отвалиться на секунду, и следующий вызов должен сходить снова.
   *
   * Параллельные одинаковые вызовы, которые стартовали до ответа первого, уйдут
   * в сеть дважды — дедупликации в полёте нет, только после ответа.
   */
  private cached<T>(method: string, args: readonly unknown[], load: () => Promise<T>): Promise<T> {
    const cache = this.responseCache;
    if (cache === null || !this.cacheMethods.has(method)) {
      return load();
    }

    const key = cacheKey(method, args);
    const hit = cache.get(key);
    if (hit !== undefined) {
      // в сеть не ходили: хуку достаётся URL того запроса, который сюда пришёл
      this.core.reportCacheHit('GET', hit.url);
      return Promise.resolve(hit.value as T);
    }

    const pending = load();
    // загрузчик собрал URL синхронно, до первого await: кладём его рядом со
    // значением, иначе попадание в кэш не сможет назвать адрес запроса
    const url = this.core.lastUrl() ?? this.core.config.baseUrl;
    // ошибку не запоминаем: вторая ветка нужна, чтобы не всплыл unhandled rejection
    void pending.then(
      (value) => cache.set(key, { value, url }),
      () => undefined,
    );
    return pending;
  }
}

/** Запись кэша: значение и URL, за которым ходили в сеть. */
interface CachedResponse {
  value: unknown;
  url: string;
}

/**
 * Ключ кэша: `метод(аргументы)`.
 *
 * Аргументы сериализуются детерминированно — ключи объектов сортируются, —
 * чтобы один и тот же вызов не промахивался мимо кэша из-за порядка полей.
 */
function cacheKey(method: string, args: readonly unknown[]): string {
  return `${method}(${args.map(serializeArg).join(',')})`;
}

function serializeArg(value: unknown): string {
  if (value === undefined) {
    return 'undefined';
  }
  if (value === null || typeof value !== 'object') {
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    return `[${value.map(serializeArg).join(',')}]`;
  }

  const entries = Object.entries(value as Record<string, unknown>)
    .filter(([, field]) => field !== undefined)
    .sort(([left], [right]) => (left < right ? -1 : left > right ? 1 : 0));

  return `{${entries.map(([key, field]) => `${JSON.stringify(key)}:${serializeArg(field)}`).join(',')}}`;
}
