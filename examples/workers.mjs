/* global Response, URL */
/**
 * Cloudflare Worker: прогноз прибытия на остановку infobus.kz отдаётся как JSON.
 *
 * Пакет не тянет ни `node:`, ни `Buffer`, ни `fs`: транспорт — стандартный
 * `fetch`, таймаут — `AbortController` + `setTimeout`. Всё это есть в Workers,
 * поэтому клиент создаётся прямо в изоляте воркера.
 *
 * `wrangler.toml`:
 *
 *     name = "infobus-prediction"
 *     main = "examples/workers.mjs"
 *     compatibility_date = "2024-09-23"
 *
 * Запросы:
 *
 *     GET /                          → Семей, остановка 472
 *     GET /?city=6&station=472       → конкретная остановка
 *
 * После публикации пакета импорт меняется на `import ... from 'infobus-kz'`:
 * Wrangler собирает бандл сам и берёт ESM-сборку из `exports`.
 */
import { InfobusApiError, InfobusClient, formatPrediction } from '../dist/index.js';

/** Семей. */
const CITY_ID = 6;
/** «Мясокомбинат (3)» — остановка по умолчанию. */
const STATION_ID = 472;

// Клиент переиспользуется между запросами: изолят живёт дольше одного запроса.
// Сети при создании нет, только чтение конфига — это безопасно на верхнем уровне.
const client = new InfobusClient({ timeoutMs: 5_000 });

export default {
  async fetch(request) {
    const url = new URL(request.url);

    if (url.pathname !== '/') {
      return respond({ error: 'not found' }, 404);
    }
    if (request.method !== 'GET') {
      return respond({ error: 'method not allowed' }, 405);
    }

    const cityId = positiveInt(url.searchParams.get('city'), CITY_ID);
    const stationId = positiveInt(url.searchParams.get('station'), STATION_ID);

    try {
      const rows = await client.prediction(cityId, stationId);
      // Порядок сервер не гарантирует, а пустой массив при 200 — норма, не сбой.
      rows.sort((a, b) => a.prediction - b.prediction);

      return respond(
        {
          cityId,
          stationId,
          arrivals: rows.map((row) => ({
            routeId: row.routeId,
            etaSeconds: row.prediction,
            eta: formatPrediction(row.prediction),
            distanceMeters: row.distance,
            speedKmh: row.speed < 0 ? null : row.speed,
            reverse: row.reverse,
          })),
        },
        200,
      );
    } catch (error) {
      if (error instanceof InfobusApiError) {
        // status 0 — таймаут или обрыв: для клиента это шлюз, а не его ошибка.
        const status =
          error.status === 0 ? 504 : error.status >= 400 && error.status < 500 ? error.status : 502;
        return respond(
          { error: 'infobus api error', apiStatus: error.status, detail: error.detail },
          status,
        );
      }

      return respond({ error: error instanceof Error ? error.message : String(error) }, 500);
    }
  },
};

/**
 * Ответ JSON с коротким кешем: прогноз живёт секундами, чаще опрашивать смысла нет.
 *
 * @param body тело ответа, сериализуется в JSON
 * @param status HTTP-статус
 * @returns ответ воркера
 */
function respond(body, status) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'public, max-age=10',
    },
  });
}

/**
 * Читает положительное целое из query, иначе берёт значение по умолчанию.
 *
 * @param raw значение из `searchParams.get`
 * @param fallback что подставить, если параметра нет или он кривой
 * @returns id для запроса
 */
function positiveInt(raw, fallback) {
  if (raw === null) {
    return fallback;
  }
  const value = Number(raw);
  return Number.isInteger(value) && value > 0 ? value : fallback;
}
