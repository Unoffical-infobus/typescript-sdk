import type { HttpCore } from '../core';
import { InfobusError } from '../errors';
import type { PathOption } from '../types/path';

const LATITUDE_LIMIT = 90;
const LONGITUDE_LIMIT = 180;

/**
 * Поиск пути между двумя точками — `GET /cities/{cityId}/pathsbwpoints`.
 *
 * Сценарий «Как доехать»: отдаёт варианты проезда, каждый — цепочка шагов.
 * Длина цепочки равна числу поездок (`1` — прямой маршрут, `2` и больше — с
 * пересадкой), длина внешнего массива — число вариантов. Варианты приходят не
 * по «лучшести»: сервер не сравнивает их между собой, сортировать и подписывать
 * «быстрее/удобнее» должен вызывающий.
 *
 * На что наступить:
 *
 * - **Имена query-параметров строгие:** `sourceLat`, `sourceLng`, `targetLat`,
 *   `targetLng`. Своё имя или перепутанные местами широта с долготой дают `400`
 *   с Go-телом валидатора либо молча пустой ответ.
 * - **`lng`, а не `lon`.** В остановках пути ключ называется `lng`; в остановках
 *   маршрута и бортах — `lon`. Парсер остановок учитывайте под оба написания.
 * - **`route.number` — строка** (`"1"`, `"А-Ш"`): к числу не приводить.
 * - **`[]` при HTTP 200** — «проложить не удалось», а не ошибка: показывайте
 *   заглушку «маршрут не найден», а не спиннер.
 * - **Кэшировать нельзя:** результат зависит от обеих координат и меняется
 *   вместе с графом маршрутов.
 * - Параметр `lang` не передаётся: названия остановок и маршрутов в ответе не
 *   локализуются.
 *
 * Координаты проверяются до запроса, и это осознанное отступление от правила
 * «модуль не бросает своих исключений». Причина: сервер не проверяет ни `NaN`,
 * ни диапазон. На `sourceLat=NaN` и `sourceLat=95` он отвечает `200` и `[]` —
 * неотличимо от честного «путь не проложен», — а `NaN` получить легко:
 * `parseFloat('')` и `Number(undefined)` дают именно его. Перепутанные широта с
 * долготой (долгота `80` в поле широты) выглядят так же. Проверка ловит это на
 * месте, до сети, и называет поле; на ответы сервера она не влияет.
 *
 * @param core транспорт клиента
 * @param cityId идентификатор города
 * @param from точка отправления, `{ lat, lng }` в градусах
 * @param to точка назначения, `{ lat, lng }` в градусах
 * @returns варианты проезда как есть; `[]`, если путь не построился
 * @throws InfobusError если координата не конечное число или вне `[-90, 90]` /
 *   `[-180, 180]`; запрос при этом не отправляется
 * @throws InfobusApiError если сервер ответил не-2xx (`400` — кривой `cityId`)
 * @throws InfobusParseError если тело не JSON
 */
export async function findPath(
  core: HttpCore,
  cityId: number,
  from: { lat: number; lng: number },
  to: { lat: number; lng: number },
): Promise<PathOption[]> {
  // async не для await: так провал валидации приходит отказом промиса, а не
  // синхронным throw из функции, которая обещала Promise
  assertCoordinate(from.lat, 'sourceLat', LATITUDE_LIMIT);
  assertCoordinate(from.lng, 'sourceLng', LONGITUDE_LIMIT);
  assertCoordinate(to.lat, 'targetLat', LATITUDE_LIMIT);
  assertCoordinate(to.lng, 'targetLng', LONGITUDE_LIMIT);

  return core.get<PathOption[]>(`/cities/${cityId}/pathsbwpoints`, {
    sourceLat: from.lat,
    sourceLng: from.lng,
    targetLat: to.lat,
    targetLng: to.lng,
  });
}

function assertCoordinate(value: number, field: string, limit: number): void {
  if (!Number.isFinite(value) || value < -limit || value > limit) {
    throw new InfobusError(
      `findPath: ${field} must be a finite number in [-${limit}, ${limit}], got ${String(value)}`,
    );
  }
}
