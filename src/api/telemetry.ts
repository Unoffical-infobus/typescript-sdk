import type { HttpCore } from '../core';
import type { Amounts } from '../types/amounts';
import type { Bus } from '../types/telemetry';

/**
 * Борта на маршруте — `GET /cities/{cityId}/routes/{routeId}/busses`.
 *
 * Единственный эндпоинт живого трекинга: координаты, курс, скорость и флаг
 * «не на связи». Опрашивайте раз в 10–15 секунд на маршрут (веб-клиент жмёт
 * раз в 5 секунд) — телеметрия всё равно приходит своей дискретностью.
 *
 * На что наступить:
 *
 * - **`lat: 0` вместе с `lon: 0`** — это отсутствие GPS-фикса, а не точка в
 *   Атлантике. Клиент такие борта отбрасывает сам, пакет их не чистит: решение
 *   «показывать или нет» зависит от карты.
 * - **`filling`** у большинства бортов `null`: датчика салона нет или он молчит.
 *   Процент рисуем только когда объект пришёл.
 * - **`offline`** — отдельный признак от `speed`: автобус в пробке стоит с
 *   `speed: 0`, но остаётся `offline: false` и рисуется обычным цветом.
 * - **Пустой массив** на несуществующий маршрут или город — норма, не `404`.
 * - **Параметр `lang` не передаётся**: локализуемых полей в ответе нет, лишний
 *   query только дробит кэш.
 * - Нечисловой `cityId`/`routeId` сервер роняет в `500`, а не в `400`
 *   ({@link InfobusApiError} со `status: 500`) — это его баг, не ваш.
 *
 * @param core транспорт клиента
 * @param cityId идентификатор города
 * @param routeId `busreportRouteId` из списка маршрутов города
 * @returns борта маршрута как есть; `[]`, если на линии никого
 * @throws InfobusApiError если сервер ответил не-2xx
 * @throws InfobusParseError если тело не JSON
 */
export function getBusses(core: HttpCore, cityId: number, routeId: number): Promise<Bus[]> {
  return core.get<Bus[]>(`/cities/${cityId}/routes/${routeId}/busses`);
}

/**
 * Количество маршрутов города — `GET /cities/{cityId}/routeamount`.
 *
 * Тело — голое число, без обёртки: `45`, а не `{"count":45}`. Столько же
 * элементов в списке маршрутов города, так что отдельный запрос нужен только
 * там, где тяжёлый список маршрутов ещё не загружен (шапка интерфейса).
 *
 * Неизвестный `cityId` даёт `200` и `0` — это не ошибка, город проверяйте по
 * списку городов. Нечисловой `cityId` — `500`, `InfobusApiError`. `lang` тоже
 * не передаём: ответ числовой.
 *
 * @param core транспорт клиента
 * @param cityId идентификатор города
 * @returns число маршрутов; `0` для неизвестного города
 * @throws InfobusApiError если сервер ответил не-2xx
 * @throws InfobusParseError если тело не JSON
 */
export function getRouteAmount(core: HttpCore, cityId: number): Promise<number> {
  return core.get<number>(`/cities/${cityId}/routeamount`);
}

/**
 * Счётчики бортов города — `GET /cities/{cityId}/busamounts`.
 *
 * `lastSyncAt` — unix-**секунды**: в `new Date()` и `moment()` его подставлять
 * нельзя, получите 1970 год (`formatLastSync` из утилит делает правильно).
 * Бортов «вне маршрута» сервер не отдаёт — это `total - onRoute`.
 *
 * `onRoute: 0` вместе с `total: 0` при непустом списке маршрутов — норма: в
 * городе не настроена телеметрия. Неизвестный город отвечает теми же нулями,
 * нечисловой `cityId` — `500`.
 *
 * @param core транспорт клиента
 * @param cityId идентификатор города
 * @returns счётчики и момент последней синхронизации в секундах
 * @throws InfobusApiError если сервер ответил не-2xx
 * @throws InfobusParseError если тело не JSON
 */
export function getBusAmounts(core: HttpCore, cityId: number): Promise<Amounts> {
  return core.get<Amounts>(`/cities/${cityId}/busamounts`);
}
