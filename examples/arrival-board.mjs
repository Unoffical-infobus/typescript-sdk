#!/usr/bin/env node
/* global console, process, fetch, setTimeout, clearTimeout, AbortController, AbortSignal */
/**
 * Живое табло остановки: маршруты через остановку + прогноз прибытия,
 * обновление раз в 10 секунд — как у оригинального табло.
 *
 *     npm run build
 *     node examples/arrival-board.mjs
 *     node examples/arrival-board.mjs --station 472 --city 6 --interval 5
 *
 * Ctrl+C останавливает опрос: AbortController обрывает и паузу, и запрос,
 * который уже ушёл в сеть.
 */
import { InfobusApiError, InfobusClient, formatPrediction } from '../dist/index.js';

const DEFAULT_CITY_ID = 6; // Семей
const DEFAULT_STATION_ID = 472; // «Мясокомбинат (3)»
const DEFAULT_INTERVAL_S = 10; // веб-клиент табло опрашивает раз в 10 секунд
const MAX_PER_ROUTE = 2; // на маршрут — две ближайшие машины, как на табло

const USAGE = `Живое табло остановки.

  node examples/arrival-board.mjs [--city <id>] [--station <id>] [--interval <sec>]

  --city <id>       cityId, по умолчанию ${DEFAULT_CITY_ID} (Семей)
  --station <id>    stationId, по умолчанию ${DEFAULT_STATION_ID}
  --interval <sec>  период обновления, по умолчанию ${DEFAULT_INTERVAL_S}
  --help            эта справка`;

const options = readArgs(process.argv.slice(2));

// Один контроллер на всё: Ctrl+C отменяет и паузу, и текущий запрос.
const stop = new AbortController();
process.on('SIGINT', () => {
  console.log('\nОстанавливаюсь по Ctrl+C…');
  stop.abort();
});

const client = new InfobusClient({
  timeoutMs: 10_000,
  // HttpCore своего сигнала наружу не отдаёт, поэтому подмешиваем Ctrl+C
  // в транспорт: запрос обрывается, а не доживает до таймаута.
  // AbortSignal.any есть с Node 18.17, а у пакета минимум 22.18 — с запасом.
  fetch: (url, init = {}) =>
    fetch(url, {
      ...init,
      signal: init.signal ? AbortSignal.any([init.signal, stop.signal]) : stop.signal,
    }),
});

try {
  // Маршруты города — тяжёлый ответ, берём один раз: в прогнозе только routeId.
  const routes = await client.routes(options.cityId);
  const numberByRouteId = new Map(
    routes.map((route) => [route.busreportRouteId, route.routeNumber]),
  );

  // Что вообще ходит через остановку. null — остановки нет, это не пустой список.
  const routeIds = await client.routesAtStation(options.cityId, options.stationId);
  if (routeIds === null) {
    console.error(`Остановки ${options.stationId} нет в городе ${options.cityId}`);
    process.exit(1);
  }

  // Порядок маршрутов — как их отдал сервер, чтобы строки не прыгали.
  const order = new Map(routeIds.map((id, index) => [id, index]));
  console.log(
    `Табло остановки ${options.stationId} (город ${options.cityId}), маршрутов ${routeIds.length}`,
  );
  console.log(`Обновление каждые ${options.intervalSec} с, Ctrl+C — выход.\n`);

  while (!stop.signal.aborted) {
    await render(numberByRouteId, order);
    if (stop.signal.aborted) {
      break;
    }
    await sleep(options.intervalMs, stop.signal);
  }

  console.log('Готово.');
} catch (error) {
  if (stop.signal.aborted) {
    // Ctrl+C во время запроса — это штатный выход, а не сбой
    console.log('Готово.');
  } else {
    process.exitCode = reportError(error);
  }
}

/** Один тик: прогноз на остановку, сгруппированный по маршрутам. */
async function render(numberByRouteId, order) {
  const rows = await client.prediction(options.cityId, options.stationId);
  console.log(new Date().toLocaleTimeString('ru-RU'));

  if (rows.length === 0) {
    console.log('  движение завершено — пустой ответ, это норма\n');
    return;
  }

  const byRoute = new Map();
  for (const row of rows) {
    const list = byRoute.get(row.routeId);
    if (list === undefined) {
      byRoute.set(row.routeId, [row]);
    } else {
      list.push(row);
    }
  }

  const ids = [...byRoute.keys()].sort(
    (a, b) => (order.get(a) ?? Number.MAX_SAFE_INTEGER) - (order.get(b) ?? Number.MAX_SAFE_INTEGER),
  );

  for (const routeId of ids) {
    const number = numberByRouteId.get(routeId) ?? `#${routeId}`;
    const arrivals = byRoute
      .get(routeId)
      .sort((a, b) => a.prediction - b.prediction)
      .slice(0, MAX_PER_ROUTE)
      .map((row) => `${formatPrediction(row.prediction)}, ${formatDistance(row.distance)}`);
    console.log(`  №${number.padEnd(4)} ${arrivals.join('   ')}`);
  }
  console.log();
}

/** Пауза, которую будит Ctrl+C: без этого интервал доживает до конца. */
function sleep(ms, signal) {
  return new Promise((resolve) => {
    const timer = setTimeout(resolve, ms);
    signal.addEventListener(
      'abort',
      () => {
        clearTimeout(timer);
        resolve();
      },
      { once: true },
    );
  });
}

/** Метры — подпись под прогнозом, километры — когда метров много. */
function formatDistance(meters) {
  return meters < 1000 ? `${Math.round(meters)} м` : `${(meters / 1000).toFixed(1)} км`;
}

/** Разбирает аргументы командной строки. */
function readArgs(argv) {
  const options = {
    cityId: DEFAULT_CITY_ID,
    stationId: DEFAULT_STATION_ID,
    intervalSec: DEFAULT_INTERVAL_S,
    intervalMs: DEFAULT_INTERVAL_S * 1000,
  };

  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === '--help' || arg === '-h') {
      console.log(USAGE);
      process.exit(0);
    }
    if (arg === '--city') {
      index += 1;
      options.cityId = positiveInt(argv[index], '--city');
    } else if (arg === '--station') {
      index += 1;
      options.stationId = positiveInt(argv[index], '--station');
    } else if (arg === '--interval') {
      index += 1;
      options.intervalSec = positiveInt(argv[index], '--interval');
      options.intervalMs = options.intervalSec * 1000;
    } else {
      console.error(`Неизвестный аргумент «${arg}»\n\n${USAGE}`);
      process.exit(2);
    }
  }

  return options;
}

/** Идентификатор из аргумента: целое больше нуля. */
function positiveInt(raw, flag) {
  const value = Number(raw);
  if (!Number.isInteger(value) || value <= 0) {
    console.error(`${flag}: нужно целое положительное число, пришло «${raw}»`);
    process.exit(2);
  }
  return value;
}

/** Печатает ошибку по-человечески и возвращает код выхода. */
function reportError(error) {
  if (error instanceof InfobusApiError) {
    console.error(`API ответил ${error.status}${error.detail ? `: ${error.detail}` : ''}`);
    console.error(`  ${error.url}`);
  } else {
    console.error(error instanceof Error ? error.message : String(error));
  }
  return 1;
}
