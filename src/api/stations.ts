import type { HttpCore, Lang } from '../core';
import type { CityStation, Station, StationRouteId } from '../types/stations';

/**
 * Остановки: нитка маршрута, каталог остановок города и маршруты на остановке.
 *
 * Три разных взгляда на одни и те же остановки — не путайте их: список
 * маршрута отвечает «где идёт маршрут», каталог — «какие остановки есть в
 * городе», `routesatstation` — «что останавливается тут».
 */

/**
 * Остановки маршрута — `GET /cities/{cityId}/routes/{routeId}/stations`.
 *
 * `routeId` — это `busreportRouteId` из списка маршрутов, а не `routeNumber` и
 * не внутренний `Route.id`: у маршрута `busreportRouteId: 15` в Семее номер
 * `"1"`.
 *
 * Ответ приходит одним массивом, в котором склеены оба направления: сначала
 * `directionForward: true`, потом `false`. `sequenceNumber` идёт сквозь обе
 * половины (у маршрута 15 — 1…68), а одна физическая остановка встречается
 * дважды с тем же `id`, но другим `sequenceNumber` и `directionForward` — это
 * не дубль, а два направления кольца. Делить массив пополам по количеству
 * нельзя: половины бывают разной длины (36 и 32 у того же маршрута), делите по
 * `directionForward`.
 *
 * Несуществующий маршрут или город — `200` и `[]`. Нечисловой `cityId` или
 * `routeId` — `500`, а не `400`.
 *
 * Список статичен в течение дня: кэшируйте по `{cityId}/{routeId}`, `lang` в
 * ключ не нужен — на тело он не влияет.
 *
 * @param core транспорт клиента
 * @param cityId идентификатор города
 * @param routeId `busreportRouteId` маршрута
 * @param lang язык запроса; на тело ответа не влияет
 */
export function getRouteStations(
  core: HttpCore,
  cityId: number,
  routeId: number,
  lang?: Lang,
): Promise<Station[]> {
  return core.get<Station[]>(
    `/cities/${cityId}/routes/${routeId}/stations`,
    lang === undefined ? undefined : { lang },
  );
}

/**
 * Каталог остановок города — `GET /cities/{cityId}/stations`.
 *
 * Все остановки города плоским массивом: 672 записи / 75 КБ у Ескельдинского
 * района, 2016 / 266 КБ у Аягоза. Серверного поиска по названию нет — качайте
 * каталог один раз и фильтруйте локально; кэшируйте по `cityId`.
 *
 * Что важно вызывающему:
 *
 * - `lat`/`lon` бывают нулевыми (`0`, `0`) — это не битые числа, а отсутствие
 *   геометрии у вендора (в городе 54 таких 69 из 672). Здесь они отдаются как
 *   есть: отбрасывайте такие записи до отрисовки и до поиска «ближайшей»;
 * - `id` уникален только внутри города — пара `{cityId}/{stationId}` и есть
 *   ключ, иначе прогноз уйдёт по чужой остановке;
 * - `name` не нормализован (пробелы по краям, кавычки внутри) — перед поиском
 *   делайте `trim()` и сравнивайте в нижнем регистре;
 * - `description` часто пустая строка, у «умных» остановок — `Табло`; логику
 *   на ней не строить.
 *
 * Неизвестный город — `200` и `[]`. Нечисловой `cityId` — `400`.
 *
 * @param core транспорт клиента
 * @param cityId идентификатор города
 * @param lang язык запроса; на тело ответа не влияет
 */
export function getStationCatalog(
  core: HttpCore,
  cityId: number,
  lang?: Lang,
): Promise<CityStation[]> {
  return core.get<CityStation[]>(
    `/cities/${cityId}/stations`,
    lang === undefined ? undefined : { lang },
  );
}

/**
 * Маршруты через остановку — `GET /cities/{cityId}/stations/{stationId}/routesatstation`.
 *
 * Ответ — плоский массив `busreportRouteId` (тех же ключей, что у
 * `getRouteStations` и прогноза), а не объекты маршрутов: номера и названия
 * берите из закэшированного `getRoutes`.
 *
 * Для несуществующей остановки сервер отдаёт `null`, а не `[]` — именно это
 * функция и возвращает, ничего не подменяя. `null` и `[]` значат разное:
 * `null` — остановки (или города) нет, `[]` — остановка есть, маршрутов нет.
 * Проверяйте `Array.isArray()` перед итерацией.
 *
 * Направления ответ не различает: маршрут, проходящий через остановку только в
 * одну сторону, тоже попадёт в список. Порядок не гарантирован — сортируйте по
 * номеру из кэша маршрутов. Числовая пара ошибок: нечисловой `cityId` или
 * `stationId` — `400` с Go-телом.
 *
 * `lang` здесь нет: эндпоинт его не принимает, а в ответе нет ни одной строки.
 *
 * @param core транспорт клиента
 * @param cityId идентификатор города
 * @param stationId идентификатор остановки внутри города
 */
export function getRoutesAtStation(
  core: HttpCore,
  cityId: number,
  stationId: number,
): Promise<StationRouteId[] | null> {
  return core.get<StationRouteId[] | null>(
    `/cities/${cityId}/stations/${stationId}/routesatstation`,
  );
}
