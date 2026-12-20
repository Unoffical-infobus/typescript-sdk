import type { HttpCore } from '../core';
import type { ClosedRoad, TransportType } from '../types/closedroads';

/**
 * Ссылка на табло и два вспомогательных слоя карты.
 *
 * С табло всё просто: это чистая сборка URL, сети нет. С закрытыми дорогами —
 * наоборот, сервис недоступен, функции оставлены по контракту клиента и
 * помечены `@experimental`.
 */

/** Ответ DRF-пагинации: страница плюс абсолютный URL следующей (`null` — конец). */
export interface Paginated<T> {
  /** Записи текущей страницы. */
  results: T[];
  /** Абсолютный URL следующей страницы; `null` — список кончился. */
  next: string | null;
}

/** Параметры ссылки на табло — повторяют query страницы `/timetable/`. */
export interface TimetableUrlParams {
  /** Хост города (`serviceURL` из списка городов); по умолчанию `https://infobus.kz`. */
  serviceURL?: string;
  /** Идентификатор города. */
  cityId: number;
  /** Идентификатор остановки; заголовок берётся не отсюда, а из `stationName`. */
  stationId: number;
  /** Направление остановки: `true` — прямое, `false` — обратное. */
  directionForward: boolean;
  /** Название остановки для заголовка; кодируется автоматически. */
  stationName: string;
}

const DEFAULT_SERVICE_URL = 'https://infobus.kz';

/**
 * Ссылка на окно табло прибытия — `GET {svc}/timetable/?…`.
 *
 * Это HTML-оболочка, а не данные: сервер отдаёт страницу с пустым
 * `<div id="content">` и подключённым `js/timetable.js`, таблицу рисует уже
 * браузер — двумя городскими запросами (`routesatstation` и `prediction`) раз в
 * 10 секунд. Для программы берите эти два эндпоинта напрямую; ссылка нужна
 * только как кнопка «открыть оригинал».
 *
 * Что важно в сборке:
 *
 * - `serviceURL` уходит дважды — в хост страницы и в query: скрипт читает хост
 *   именно из query (`decodeURIComponent(url('?serviceURL'))`), а не из адреса.
 * - `sn` обязательно кодируется: кириллица, пробелы и скобки в сыром виде ломают
 *   ссылку. Кодирование через `encodeURIComponent` — пробел становится `%20`, а
 *   не `+`, как у `URLSearchParams`.
 * - `sdf` — `true`/`false` строкой: скрипт разбирает его через `JSON.parse`.
 * - `lang` у страницы нет: подписи таблицы захардкожены по-русски, мимо бандлов.
 *
 * `stationName` попадает в HTML заголовка без экранирования, так что
 * пользовательский ввод сюда не передавайте — только имя из API.
 *
 * @param params параметры остановки; `serviceURL` по умолчанию `https://infobus.kz`
 * @returns абсолютный URL страницы табло
 */
export function timetableUrl(params: TimetableUrlParams): string {
  const serviceURL = (params.serviceURL ?? DEFAULT_SERVICE_URL).replace(/\/+$/, '');
  const stationName = encodeURIComponent(params.stationName);

  return (
    `${serviceURL}/timetable/` +
    `?serviceURL=${serviceURL}` +
    `&cid=${params.cityId}` +
    `&sid=${params.stationId}` +
    `&sdf=${String(params.directionForward)}` +
    `&sn=${stationName}`
  );
}

/**
 * Закрытые участки дорог города — `GET /closedroads/cr/api/v1/roads/`.
 *
 * @experimental
 *
 * С 2026-10-12 сервис отвечает `404` на все пути, включая корень; проверено
 * повторно 2026-12-20 — живого ответа нет. Функция оставлена по контракту
 * клиента: адрес, параметры и форма ответа восстановлены по коду веб-клиента
 * (`ROADS_URL`, `drawRoad`, `getRoadPopupContent`), то есть это гипотеза, а не
 * наблюдение. Перед использованием проверьте доступность вручную.
 *
 * Список приходит DRF-пагинацией: идите по абсолютному `next`, пока он не
 * станет `null`; пустой `results` при непустом `next` — не повод
 * останавливаться. У записи `ttype` может отсутствовать — тогда линия рисуется
 * нейтральным стилем и не попадает в легенду. `finish_date: null` — «до
 * отмены», не пустая строка.
 *
 * Клиент веб-сервиса ходит на `http://infobus.kz` (схема захардкожена в его
 * константах); здесь схема берётся из `baseUrl` транспорта, по умолчанию
 * `https://infobus.kz`. На `404` это не влияет.
 *
 * @param core транспорт клиента
 * @param cityId идентификатор города для фильтра `city`
 * @returns первая страница дорог и ссылка на следующую
 * @throws InfobusApiError `404` от nginx (HTML, не JSON) — текущая реальность;
 *   тело сохраняется в `body`
 */
export function getClosedRoads(core: HttpCore, cityId: number): Promise<Paginated<ClosedRoad>> {
  return core.get<Paginated<ClosedRoad>>('/closedroads/cr/api/v1/roads/', {
    format: 'json',
    city: cityId,
  });
}

/**
 * Справочник видов транспорта для легенды — `GET /closedroads/cr/api/v1/transport-types/`.
 *
 * @experimental
 *
 * С 2026-10-12 сервис отвечает `404` на все пути; проверено повторно 2026-12-20
 * — живого ответа нет. Оставлено по контракту клиента: форма восстановлена по
 * коду веб-клиента (`TRANSPORT_TYPES_URL`), это гипотеза.
 *
 * Загружайте до дорог: `ttype` записи ссылается на эти типы и даёт цвет с
 * толщиной линии. Без справочника линии рисовать можно, легенды не будет.
 * Пагинация та же: `{ results, next }`, идти по `next` до `null`.
 *
 * @param core транспорт клиента
 * @returns первая страница типов транспорта и ссылка на следующую
 * @throws InfobusApiError `404` от nginx (HTML, не JSON) — текущая реальность
 */
export function getTransportTypes(core: HttpCore): Promise<Paginated<TransportType>> {
  return core.get<Paginated<TransportType>>('/closedroads/cr/api/v1/transport-types/', {
    format: 'json',
  });
}
