#!/usr/bin/env node
/* global console, process */
/**
 * Геометрия маршрута: нитка из `Route.location` → bbox, длина и число точек.
 * Haversine считается локально: тянуть turf ради одной суммы по 500 точкам
 * незачем.
 *
 *     npm run build
 *     node examples/route-map.mjs
 *     node examples/route-map.mjs --route 15 --city 6
 *
 * `--route` — это `busreportRouteId` из списка маршрутов, а не номер для
 * человека: номера бывают строками вроде «А-Ш».
 */
import { InfobusApiError, InfobusClient, parseLocation } from '../dist/index.js';

const DEFAULT_CITY_ID = 6; // Семей
const DEFAULT_ROUTE_ID = 15; // «Мясокомбинат - ТЛЦ Северный», номер «1»
const EARTH_RADIUS_M = 6_371_008.8; // средний радиус Земли, метры

const USAGE = `Геометрия маршрута: bbox, длина нитки, число точек.

  node examples/route-map.mjs [--route <busreportRouteId>] [--city <id>]

  --route <id>   busreportRouteId, по умолчанию ${DEFAULT_ROUTE_ID}
  --city <id>    cityId, по умолчанию ${DEFAULT_CITY_ID} (Семей)
  --help         эта справка`;

const options = readArgs(process.argv.slice(2));
const client = new InfobusClient({ timeoutMs: 30_000 });

try {
  // Нитка маршрута лежит в том же тяжёлом ответе, что и остальные маршруты.
  const routes = await client.routes(options.cityId);
  const route = routes.find((item) => item.busreportRouteId === options.routeId);
  if (route === undefined) {
    const numbers = routes.map((item) => item.routeNumber);
    const preview = numbers.slice(0, 15).join(', ');
    throw new Error(
      `маршрута ${options.routeId} нет в городе ${options.cityId}; в списке ${numbers.length} номеров: ` +
        `${preview}${numbers.length > 15 ? ', …' : ''}`,
    );
  }

  // location: пары «долгота широта» через запятую, парсер отдаёт { lat, lng }.
  const points = parseLocation(route.location);
  const latitudes = points.map((point) => point.lat);
  const longitudes = points.map((point) => point.lng);
  const box = {
    minLat: Math.min(...latitudes),
    maxLat: Math.max(...latitudes),
    minLng: Math.min(...longitudes),
    maxLng: Math.max(...longitudes),
  };
  const lengthM = polylineLengthM(points);

  console.log(`Город ${options.cityId}: маршрутов ${routes.length}`);
  console.log(
    `Маршрут busreportRouteId ${route.busreportRouteId} — ` +
      `№${route.routeNumber} «${route.routeName}»`,
  );
  console.log(`Точек в нитке: ${points.length} (прямая и обратная половины подряд)`);
  console.log(
    `bbox: широта ${format(box.minLat)}…${format(box.maxLat)}, ` +
      `долгота ${format(box.minLng)}…${format(box.maxLng)}`,
  );
  console.log(
    `Центр bbox: ${format((box.minLat + box.maxLat) / 2)}, ${format((box.minLng + box.maxLng) / 2)}`,
  );
  console.log(`Длина нитки: ${formatDistance(lengthM)} (обе половины сложены, по Haversine)`);
  console.log(
    `Первый отрезок: ${formatDistance(haversineMeters(points[0], points[1]))}, ` +
      `средний шаг: ${formatDistance(lengthM / (points.length - 1))}`,
  );
} catch (error) {
  process.exitCode = reportError(error);
}

/** Длина ломаной: сумма расстояний между соседними точками. */
function polylineLengthM(points) {
  let total = 0;
  for (let index = 1; index < points.length; index += 1) {
    total += haversineMeters(points[index - 1], points[index]);
  }
  return total;
}

/** Расстояние по большому кругу между двумя точками, метры. */
function haversineMeters(a, b) {
  const rad = (degrees) => (degrees * Math.PI) / 180;
  const dLat = rad(b.lat - a.lat);
  const dLng = rad(b.lng - a.lng);
  const h =
    Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * EARTH_RADIUS_M * Math.asin(Math.sqrt(h));
}

/** Метры или километры — смотря что читается лучше. */
function formatDistance(meters) {
  return meters < 1000 ? `${Math.round(meters)} м` : `${(meters / 1000).toFixed(2)} км`;
}

/** Координата с пятью знаками — как в исходной строке. */
function format(value) {
  return value.toFixed(5);
}

/** Разбирает аргументы командной строки. */
function readArgs(argv) {
  const parsed = { cityId: DEFAULT_CITY_ID, routeId: DEFAULT_ROUTE_ID };

  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === '--help' || arg === '-h') {
      console.log(USAGE);
      process.exit(0);
    }
    if (arg === '--route') {
      index += 1;
      parsed.routeId = positiveInt(argv[index], '--route');
    } else if (arg === '--city') {
      index += 1;
      parsed.cityId = positiveInt(argv[index], '--city');
    } else {
      console.error(`Неизвестный аргумент «${arg}»\n\n${USAGE}`);
      process.exit(2);
    }
  }

  return parsed;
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
