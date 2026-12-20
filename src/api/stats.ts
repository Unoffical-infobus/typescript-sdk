import type { HttpCore } from '../core';
import { InfobusError } from '../errors';
import type { RouteViewStat, StationViewStat } from '../types/stats';

/**
 * Добровольная аналитика сервиса — `POST /statistic/add`.
 *
 * Контракт один на два события, различаются они набором полей: `rid`/`rn` для
 * карточки маршрута, `sid`/`sn` для клика по остановке. Смешивать наборы нельзя.
 *
 * Что важно знать перед вызовом:
 *
 * - **Fire-and-forget.** Сервер отвечает `{}` и `200`, ответ ни на что не
 *   влияет. Не блокируйте интерфейс ожиданием и не ретрайте при обрыве: это
 *   добровольная статистика в пользу сервиса, а не часть получения данных.
 * - **Только form-urlencoded.** `jQuery.post` шлёт форму; JSON сервер не ждёт,
 *   поэтому здесь {@link HttpCore.postForm}, а не JSON-POST.
 * - **`t` всегда `web`.** Веб-клиент других значений не отправляет; поле
 *   проставляется здесь же и является константой.
 * - **Идентификаторы проверяются до запроса.** `cid`, `rid`, `sid` — целые
 *   положительные числа; `NaN`/`undefined` превратились бы в форму `rid=NaN`,
 *   на которую сервер отвечает `500`. Вместо мусорного запроса —
 *   {@link InfobusError} с именем поля.
 */

/**
 * Событие «открыли карточку маршрута» — `POST /statistic/add`.
 *
 * Отправляйте в обработчике выбора маршрута, без `await` в UI: результат не
 * нужен. `rn` собирается как `routeNumber + " - " + routeName`; для маршрута 15
 * Семея это `1 - Мясокомбинат - ТЛЦ Северный` — в поле идёт номер, а не
 * `busreportRouteId`.
 *
 * @param core транспорт клиента
 * @param input поля события; `t` игнорируется и всегда уходит как `web`
 * @returns ничего; сервер отвечает `{}`
 * @throws InfobusError если `cid` или `rid` не целое положительное число;
 *   запрос при этом не отправляется
 * @throws InfobusApiError если сервер ответил не-2xx
 */
export async function sendRouteView(core: HttpCore, input: RouteViewStat): Promise<void> {
  // async не для await: провал валидации должен быть отказом промиса, а не
  // синхронным throw из функции, которая обещает Promise
  assertId(input.cid, 'cid', 'sendRouteView');
  assertId(input.rid, 'rid', 'sendRouteView');

  await core.postForm('/statistic/add', {
    cid: input.cid,
    rid: input.rid,
    rn: input.rn,
    t: 'web',
  });
}

/**
 * Событие «кликнули по остановке» — `POST /statistic/add`.
 *
 * Отправляйте в обработчике клика по маркеру. `sn` — имя остановки как есть,
 * вместе с хвостами: `Мясокомбинат (3)`.
 *
 * @param core транспорт клиента
 * @param input поля события; `t` игнорируется и всегда уходит как `web`
 * @returns ничего; сервер отвечает `{}`
 * @throws InfobusError если `cid` или `sid` не целое положительное число;
 *   запрос при этом не отправляется
 * @throws InfobusApiError если сервер ответил не-2xx
 */
export async function sendStationView(core: HttpCore, input: StationViewStat): Promise<void> {
  assertId(input.cid, 'cid', 'sendStationView');
  assertId(input.sid, 'sid', 'sendStationView');

  await core.postForm('/statistic/add', {
    cid: input.cid,
    sid: input.sid,
    sn: input.sn,
    t: 'web',
  });
}

/**
 * Отсекает отсутствующие и нечисловые id до сети.
 *
 * Сообщение называет функцию и поле: в логе приложения видно, какое событие
 * собрано криво, без чтения стека.
 */
function assertId(value: number, field: string, fn: string): void {
  if (!Number.isSafeInteger(value) || value <= 0) {
    throw new InfobusError(`${fn}: ${field} must be a positive integer, got ${String(value)}`);
  }
}
