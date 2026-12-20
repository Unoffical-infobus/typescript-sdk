/**
 * Инварианты методов клиента для `@bejiihiu/design-contracts`.
 *
 * Таблица {@link SPECS} — единственное место, где записано, что метод принимает
 * и что обещает вернуть. `withContracts()` берёт запись по имени метода и
 * оборачивает метод в `contract()`; без `withContracts` ни один предикат не
 * выполняется и peer-пакет не загружается.
 *
 * Предикаты терпимы к тому, что сервер реально отдаёт: `[]` — валидный ответ
 * списка, `null` у `routesAtStation` — валидный ответ, `speed: -1` — валидная
 * скорость. Проверяется форма ответа, а не «похожесть на ожидаемое»: ошибка
 * здесь означала бы, что вендор сменил контракт.
 */

import { all, condition } from '@bejiihiu/design-contracts';
import type { ConditionPredicate, PostPredicate } from '@bejiihiu/design-contracts';

/**
 * Нижняя граница `generatedTime`: 2020-09-13, unix-миллисекунды.
 *
 * Поле приходит в миллисекундах, и самая частая ошибка разбора — прочитать его
 * как секунды. Метка раньше этой границы означает именно такую ошибку (или
 * неверные часы), а не живой прогноз.
 */
export const MIN_GENERATED_TIME = 1.6e12;

/** Одиннадцать полей строки прогноза — как в `Prediction` из `src/types`. */
export const PREDICTION_KEYS = [
  'routeId',
  'stationId',
  'prediction',
  'distance',
  'avgSpeed',
  'speed',
  'reverse',
  'mainPrediction',
  'generatedTime',
  'messageTime',
  'busIMEI',
] as const;

/** Что проверять у одного метода. Пустой массив — секция не проверяется. */
export interface MethodSpec {
  /** Предусловия: получают аргументы метода в порядке сигнатуры. */
  readonly pre?: readonly ConditionPredicate<unknown[]>[];
  /** Постусловия: получают разрешённый результат вызова. */
  readonly post?: readonly PostPredicate<unknown[], unknown>[];
}

/**
 * `id` любого ресурса: целое положительное число, представимое точно.
 *
 * Проверяется `Number.isSafeInteger`, а не `typeof`: `NaN`, `1.5` и `2**53`
 * сервер превращает в мусорный путь или в `500`.
 */
export const isId = condition(
  (value: unknown) => typeof value === 'number' && Number.isSafeInteger(value) && value > 0,
  { name: 'id is a positive safe integer', message: 'id must be a positive safe integer' },
);

/** Язык запроса: `ru`, `kk`, `en` или `undefined` — тогда берётся из конфига. */
export const isLang = condition(
  (value: unknown) => value === undefined || value === 'ru' || value === 'kk' || value === 'en',
  { name: 'lang is ru, kk or en', message: 'lang must be one of ru, kk, en' },
);

/**
 * Предусловия позиционные: `contract()` раскладывает аргументы вызова по
 * предикатам по порядку. У методов с необязательным `lang` аргументов может
 * прийти меньше, чем объявлено в сигнатуре, поэтому `(id, lang?)` проверяется
 * одним предикатом, а не парой «сначала id, потом lang»: второй предикат пары
 * получил бы id вместо языка.
 */
export const isIdLangQuery = condition(
  (id: unknown, lang: unknown) => isId.check(id) && isLang.check(lang),
  { name: 'id and lang' },
);

/** То же для `(cityId, routeId, lang?)` — `routeStations`. */
export const isTwoIdsLangQuery = condition(
  (cityId: unknown, routeId: unknown, lang: unknown) =>
    isId.check(cityId) && isId.check(routeId) && isLang.check(lang),
  { name: 'two ids and lang' },
);

/** Широта: конечное число в `[-90, 90]`. */
export const isLat = condition(
  (value: unknown) => typeof value === 'number' && Number.isFinite(value) && Math.abs(value) <= 90,
  { name: 'lat is within [-90, 90]' },
);

/** Долгота: конечное число в `[-180, 180]`. */
export const isLng = condition(
  (value: unknown) => typeof value === 'number' && Number.isFinite(value) && Math.abs(value) <= 180,
  { name: 'lng is within [-180, 180]' },
);

/** Обычный объект (не массив, не `null`). */
export const isObject = condition(
  (value: unknown) => typeof value === 'object' && value !== null && !Array.isArray(value),
  { name: 'value is an object' },
);

/** Точка `{ lat, lng }` в градусах — как её ждёт `findPath`. */
export const isPoint = all(
  isObject,
  condition((value: unknown) => isLat.check((value as { lat?: unknown }).lat), {
    name: 'point has a valid lat',
  }),
  condition((value: unknown) => isLng.check((value as { lng?: unknown }).lng), {
    name: 'point has a valid lng',
  }),
);

/** Запрос пути: `(cityId, from, to)`; координаты проверяются до сети. */
export const isPathQuery = condition(
  (cityId: unknown, from: unknown, to: unknown) =>
    isId.check(cityId) && isPoint.check(from) && isPoint.check(to),
  { name: 'path query' },
);

/** Ответ-список: массив любого содержимого, включая пустой. */
export const isArray = condition((value: unknown) => Array.isArray(value), {
  name: 'value is an array',
});
/** Тело — строка. */
export const isString = condition((value: unknown) => typeof value === 'string', {
  name: 'value is a string',
});

/** Ссылка на табло: абсолютный `http`/`https` URL. */
export const isHttpUrl = condition(
  (value: unknown) => typeof value === 'string' && value.startsWith('http'),
  { name: 'value is an absolute http url' },
);

/** POST статистики ничего не возвращает — успех это `undefined`. */
export const isUndefined = condition((value: unknown) => value === undefined, {
  name: 'value is undefined',
});

/**
 * `routesAtStation`: массив `busreportRouteId` или `null`.
 *
 * `null` — остановки нет, `[]` — остановка есть, маршрутов нет. Разница важна,
 * поэтому `null` пропускается, а не превращается в «пустой список».
 */
export const isRouteIdList = condition(
  (value: unknown) =>
    value === null || (Array.isArray(value) && value.every((id) => typeof id === 'number')),
  { name: 'route id list or null' },
);

/** `routeAmount`: голое целое число `>= 0`; неизвестный город отвечает `0`. */
export const isRouteAmount = condition(
  (value: unknown) => typeof value === 'number' && Number.isInteger(value) && value >= 0,
  { name: 'route amount is a non-negative integer' },
);

/** Одна строка прогноза: все 11 полей на месте и с правильными типами. */
export const isPredictionRow = condition(
  (value: unknown) => {
    if (!isObject.check(value)) return false;

    const row = value as Record<string, unknown>;
    if (!PREDICTION_KEYS.every((key) => key in row)) return false;

    const generatedTime = row['generatedTime'];
    if (!isFiniteNumber(generatedTime) || generatedTime <= MIN_GENERATED_TIME) return false;

    return (
      isFiniteNumber(row['routeId']) &&
      isFiniteNumber(row['stationId']) &&
      isFiniteNumber(row['prediction']) &&
      isFiniteNumber(row['distance']) &&
      isFiniteNumber(row['avgSpeed']) &&
      isFiniteNumber(row['speed']) &&
      isFiniteNumber(row['messageTime']) &&
      typeof row['reverse'] === 'boolean' &&
      typeof row['mainPrediction'] === 'boolean' &&
      typeof row['busIMEI'] === 'string'
    );
  },
  { name: 'prediction row' },
);

/** Список прогнозов; пустой список — норма (ночь, маршрут не работает). */
export const isPredictionList = condition(
  (value: unknown) => Array.isArray(value) && value.every((row) => isPredictionRow.check(row)),
  { name: 'prediction list' },
);

/**
 * `busAmounts`: счётчики бортов.
 *
 * `onRoute > total` — не «странные данные», а сломанный инвариант: бортов на
 * линии не может быть больше, чем всего.
 */
export const isBusAmounts = condition(
  (value: unknown) => {
    if (!isObject.check(value)) return false;

    const { lastSyncAt, onRoute, total } = value as Record<string, unknown>;
    return (
      isFiniteNumber(lastSyncAt) &&
      isFiniteNumber(onRoute) &&
      isFiniteNumber(total) &&
      onRoute <= total
    );
  },
  { name: 'bus amounts' },
);

/** DRF-пагинация: объект с массивом `results` (и ссылкой `next` рядом). */
export const isPage = condition(
  (value: unknown) =>
    isObject.check(value) && Array.isArray((value as { results?: unknown }).results),
  { name: 'paginated page with results' },
);

/** Событие статистики маршрута: `cid`/`rid` — id, `rn` — строка. */
export const isRouteViewStat = condition(
  (value: unknown) =>
    isObject.check(value) &&
    isId.check((value as { cid?: unknown }).cid) &&
    isId.check((value as { rid?: unknown }).rid) &&
    isString.check((value as { rn?: unknown }).rn),
  { name: 'route view stat' },
);

/** Событие статистики остановки: `cid`/`sid` — id, `sn` — строка. */
export const isStationViewStat = condition(
  (value: unknown) =>
    isObject.check(value) &&
    isId.check((value as { cid?: unknown }).cid) &&
    isId.check((value as { sid?: unknown }).sid) &&
    isString.check((value as { sn?: unknown }).sn),
  { name: 'station view stat' },
);

/**
 * Параметры ссылки на табло.
 *
 * `stationName` едет в HTML-заголовок страницы и в `sn`: пустое имя даёт ссылку
 * с пустым заголовком, поэтому предусловие его отсекает.
 */
export const isTimetableParams = condition(
  (value: unknown) => {
    if (!isObject.check(value)) return false;

    const params = value as Record<string, unknown>;
    const stationName = params['stationName'];
    return (
      isId.check(params['cityId']) &&
      isId.check(params['stationId']) &&
      typeof params['directionForward'] === 'boolean' &&
      typeof stationName === 'string' &&
      stationName.trim().length > 0 &&
      (params['serviceURL'] === undefined || typeof params['serviceURL'] === 'string')
    );
  },
  { name: 'timetable url params' },
);

/**
 * Таблица инвариантов по имени метода `InfobusClient`.
 *
 * Порядок ключей повторяет `src/client.ts`, чтобы сверка глазами была дешёвой.
 * Метод без записи здесь `withContracts()` не оборачивает — публичных таких нет.
 */
export const SPECS = {
  countries: { pre: [isLang], post: [isArray] },
  cities: { pre: [isIdLangQuery], post: [isArray] },
  allCities: { pre: [isLang], post: [isArray] },
  city: { pre: [isIdLangQuery], post: [isObject] },
  routes: { pre: [isIdLangQuery], post: [isArray] },
  routeStations: { pre: [isTwoIdsLangQuery], post: [isArray] },
  stationCatalog: { pre: [isIdLangQuery], post: [isArray] },
  routesAtStation: { pre: [isId, isId], post: [isRouteIdList] },
  busses: { pre: [isId, isId], post: [isArray] },
  routeAmount: { pre: [isId], post: [isRouteAmount] },
  busAmounts: { pre: [isId], post: [isBusAmounts] },
  prediction: { pre: [isId, isId], post: [isPredictionList] },
  findPath: { pre: [isPathQuery], post: [isArray] },
  sendRouteView: { pre: [isRouteViewStat], post: [isUndefined] },
  sendStationView: { pre: [isStationViewStat], post: [isUndefined] },
  messages: { pre: [isLang], post: [isString] },
  messagesParsed: { pre: [isLang], post: [isObject] },
  timetableUrl: { pre: [isTimetableParams], post: [isHttpUrl] },
  closedRoads: { pre: [isId], post: [isPage] },
  transportTypes: { post: [isPage] },
} satisfies Record<string, MethodSpec>;

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}
