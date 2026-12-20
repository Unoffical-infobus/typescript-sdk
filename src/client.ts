import { HttpCore } from './core';
import type { InfobusConfig } from './core';

/**
 * Клиент API infobus.kz.
 *
 * Сейчас это каркас: транспорт и настройки есть, методы эндпоинтов добавляют
 * модули из `src/api/*`. Каждый метод — тонкая обёртка над
 * `this.core.get(...)` / `this.core.postForm(...)`.
 */
export class InfobusClient {
  /** Транспорт: URL, таймауты, разбор ошибок. */
  readonly core: HttpCore;

  constructor(config?: InfobusConfig) {
    this.core = new HttpCore(config);
  }
}
