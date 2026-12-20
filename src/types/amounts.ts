/**
 * Счётчики бортов города — `GET /cities/{cityId}/busamounts`.
 */

/** Сколько бортов в городе и когда последний раз синхронизировалась телеметрия. */
export interface Amounts {
  /**
   * Время последней синхронизации телеметрии, unix-**секунды**.
   *
   * Не путайте с `Prediction.generatedTime` (миллисекунды) и
   * `Filling.updated_at` (ISO-строка): клиент форматирует это значение как
   * `DD.MM.YYYY HH:mm`.
   */
  lastSyncAt: number;
  /** Бортов на линии. */
  onRoute: number;
  /** Всего бортов в городе; «вне маршрута» сервер не отдаёт — считайте `total - onRoute`. */
  total: number;
}
