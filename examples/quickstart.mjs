#!/usr/bin/env node
/* global console, process, setTimeout */
/**
 * Быстрый старт на живом API: города → маршруты Семея → борта маршрута 15 →
 * прогноз на остановке 472. Четыре запроса, пауза между ними, вывод для
 * человека.
 *
 * Запуск из корня репозитория (нужен собранный dist):
 *
 *     npm run build
 *     node examples/quickstart.mjs
 *
 * Константы ниже — реальные id сервиса: Семей `cityId 6`, маршрут
 * `busreportRouteId 15` (номер «1»), остановка `472` («Мясокомбинат (3)»).
 */
import { InfobusApiError, InfobusClient, formatPrediction } from '../dist/index.js';

const CITY_ID = 6;
const ROUTE_ID = 15;
const STATION_ID = 472;
const PAUSE_MS = 250;

const client = new InfobusClient({ timeoutMs: 20_000 });

try {
  // 1. Все города одним запросом — замена цикла «страны → города страны».
  const cities = await client.allCities();
  const city = cities.find((item) => item.id === CITY_ID);
  if (city === undefined) {
    throw new Error(`города ${CITY_ID} нет в /cities`);
  }
  console.log(`Городов в сервисе: ${cities.length}`);
  console.log(`Город: ${city.name} (cityId ${city.id}), центр ${city.lat}, ${city.lon}`);
  await pause();

  // 2. Маршруты города. Ответ тяжёлый: в каждом маршруте лежит вся нитка,
  // поэтому берём его один раз и держим в памяти.
  const routes = await client.routes(CITY_ID);
  const route = routes.find((item) => item.busreportRouteId === ROUTE_ID);
  if (route === undefined) {
    throw new Error(`маршрута ${ROUTE_ID} нет в городе ${city.name}`);
  }
  // В прогнозе есть только routeId — номера маршрутов берём из этого же списка.
  const numberByRouteId = new Map(routes.map((item) => [item.busreportRouteId, item.routeNumber]));

  console.log(`Маршрутов в городе: ${routes.length}`);
  console.log(
    `Маршрут: busreportRouteId ${route.busreportRouteId}, ` +
      `№${route.routeNumber} «${route.routeName}»`,
  );
  await pause();

  // 3. Борта на маршруте — единственный живой эндпоинт. Пустой массив — норма.
  const busses = await client.busses(CITY_ID, ROUTE_ID);
  if (busses.length === 0) {
    console.log('Бортов на линии нет (пусто — норма: ночь, обед, конец смены)');
  } else {
    console.log(`Бортов на линии: ${busses.length}`);
    for (const bus of busses) {
      // speed: -1 значит «неизвестна», а не «стоит»
      const speed = bus.speed < 0 ? 'скорость неизвестна' : `${bus.speed} км/ч`;
      console.log(
        `  ${bus.name.padEnd(10)} ${speed}, ${bus.offline ? 'не на связи' : 'на маршруте'}`,
      );
    }
  }
  await pause();

  // 4. Прогноз прибытия на остановку: секунды до прибытия, порядок не гарантирован.
  const rows = await client.prediction(CITY_ID, STATION_ID);
  console.log(`Прогноз на остановке ${STATION_ID}:`);
  if (rows.length === 0) {
    console.log('  пусто — движение завершено, это не ошибка');
  } else {
    rows.sort((a, b) => a.prediction - b.prediction);
    for (const row of rows) {
      const number = numberByRouteId.get(row.routeId) ?? `#${row.routeId}`;
      const speed = row.speed < 0 ? 'скорость неизвестна' : `${row.speed} км/ч`;
      console.log(
        `  №${number.padEnd(4)} через ${formatPrediction(row.prediction).padEnd(8)} ` +
          `(${row.distance} м, ${speed}${row.reverse ? ', обратное направление' : ''})`,
      );
    }
  }
} catch (error) {
  process.exitCode = reportError(error);
}

/** Пауза между запросами: чужой сервер не любит очередь. */
function pause() {
  return new Promise((resolve) => setTimeout(resolve, PAUSE_MS));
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
