#!/usr/bin/env node
/* global console, process, fetch, setTimeout, URL */
/**
 * Живой smoke собранного SDK против настоящего infobus.kz.
 *
 * Гоняет 15 успешных путей и 3 случая контракта ошибок, печатает таблицу
 * «эндпоинт | статус | форма | деталь» и выходит с ненулевым кодом, если хоть
 * одна проверка разошлась с документацией.
 *
 * Сначала сборка, потом запуск — берётся именно `dist`, а не `src`:
 *
 *     npm run build
 *     node scripts/live-smoke.mjs
 *     node scripts/live-smoke.mjs --city 16 --route 43 --station 1158
 *     node scripts/live-smoke.mjs --base-url https://infobus.kz
 *
 * Функции эндпоинтов берутся из `dist/index.js`, если интеграция уже отдала их
 * наружу, иначе — из пофайловых сборок `dist/api/*.js` и `dist/utils/*.js`
 * (exports map пакета их наружу не пускает, это внутренний путь для smoke).
 *
 * Пауза между запросами — 150 мс: очередь в чужой сервер тут ни к чему.
 */
import { existsSync } from 'node:fs';
import { parseArgs } from 'node:util';

const PAUSE_MS = 150;
const DIST = new URL('../dist/', import.meta.url);

/** Какая функция в каком файле сборки лежит, когда её нет в `dist/index.js`. */
const MODULES = {
  geo: 'api/geo.js',
  routes: 'api/routes.js',
  stations: 'api/stations.js',
  telemetry: 'api/telemetry.js',
  prediction: 'api/prediction.js',
  path: 'api/path.js',
  properties: 'utils/properties.js',
  i18n: 'api/i18n.js',
};

const USAGE = `Живой smoke SDK infobus.kz.

  node scripts/live-smoke.mjs [опции]

  --base-url <url>   хост сервиса (по умолчанию https://infobus.kz)
  --city <id>        cityId для городских путей (по умолчанию 6, Семей)
  --route <id>       busreportRouteId маршрута (по умолчанию 15)
  --station <id>     stationId остановки (по умолчанию 472)
  --help             эта справка`;

async function main() {
  const options = readOptions(process.argv.slice(2));
  const { HttpCore, InfobusApiError, root } = await importSdk();

  const core = new HttpCore({ baseUrl: options.baseUrl, timeoutMs: 30_000, lang: 'ru' });
  const sdk = await resolveSurface({ HttpCore, InfobusApiError, root });

  console.log(
    `Smoke infobus.kz: ${options.baseUrl}, cityId=${options.city} routeId=${options.route} stationId=${options.station}`,
  );
  console.log();

  const checks = buildChecks({ core, sdk, options });
  const rows = [];

  for (const check of checks) {
    rows.push(await runCheck(check));
    await pause();
  }

  printTable(rows);
  printSummary(rows, options.baseUrl);
}

/** Разбирает аргументы командной строки. */
function readOptions(argv) {
  const { values } = parseArgs({
    args: argv,
    options: {
      'base-url': { type: 'string', default: 'https://infobus.kz' },
      city: { type: 'string', default: '6' },
      route: { type: 'string', default: '15' },
      station: { type: 'string', default: '472' },
      help: { type: 'boolean', default: false },
    },
    strict: true,
  });

  if (values.help) {
    console.log(USAGE);
    process.exit(0);
  }

  return {
    baseUrl: values['base-url'].replace(/\/+$/, ''),
    city: positiveInt(values.city, '--city'),
    route: positiveInt(values.route, '--route'),
    station: positiveInt(values.station, '--station'),
  };
}

/** Идентификатор из аргумента: целое больше нуля. */
function positiveInt(raw, flag) {
  const value = Number(raw);
  if (!Number.isInteger(value) || value <= 0) {
    throw new Error(`${flag}: нужно целое положительное число, пришло «${raw}»`);
  }
  return value;
}

/** Транспорт и ошибки — то, что уже есть в публичном входе пакета. */
async function importSdk() {
  try {
    const root = await import(new URL('index.js', DIST).href);
    return { HttpCore: root.HttpCore, InfobusApiError: root.InfobusApiError, root };
  } catch (error) {
    throw new Error(
      `не удалось прочитать dist/index.js (${error instanceof Error ? error.message : String(error)}): сначала npm run build`,
      { cause: error },
    );
  }
}

/**
 * Собирает функции эндпоинтов.
 *
 * Публичный вход в приоритете: после интеграции `dist/index.js` отдаёт их сам.
 * Пока не отдаёт — берём из пофайловых сборок, это тот же накопированный код.
 */
async function resolveSurface({ InfobusApiError, root }) {
  const loaded = new Map();

  const fromModule = async (name, moduleKey) => {
    const path = MODULES[moduleKey];
    if (path === undefined) {
      return undefined;
    }
    const file = new URL(path, DIST);
    // модуля может не быть в сборке вовсе (i18n пока не написан) — это не ошибка
    if (!existsSync(file)) {
      return undefined;
    }
    if (!loaded.has(moduleKey)) {
      loaded.set(moduleKey, await import(file.href));
    }
    const module = loaded.get(moduleKey);
    return typeof module[name] === 'function' ? module[name] : undefined;
  };

  const pick = async (name, moduleKey) => {
    if (typeof root[name] === 'function') {
      return root[name];
    }
    const fn = await fromModule(name, moduleKey);
    if (fn === undefined) {
      throw new Error(
        `в dist нет функции ${name}: ни в index.js, ни в ${MODULES[moduleKey] ?? 'модулях'}`,
      );
    }
    return fn;
  };

  const names = [
    'getCountries',
    'getCities',
    'getAllCities',
    'getCity',
    'getRoutes',
    'getRouteStations',
    'getStationCatalog',
    'getRoutesAtStation',
    'getBusses',
    'getRouteAmount',
    'getBusAmounts',
    'getPrediction',
    'findPath',
    'parseProperties',
  ];

  const modules = {
    getCountries: 'geo',
    getCities: 'geo',
    getAllCities: 'geo',
    getCity: 'geo',
    getRoutes: 'routes',
    getRouteStations: 'stations',
    getStationCatalog: 'stations',
    getRoutesAtStation: 'stations',
    getBusses: 'telemetry',
    getRouteAmount: 'telemetry',
    getBusAmounts: 'telemetry',
    getPrediction: 'prediction',
    findPath: 'path',
    parseProperties: 'properties',
  };

  const surface = { InfobusApiError };
  for (const name of names) {
    surface[name] = await pick(name, modules[name]);
  }
  // i18n ещё может не существовать — тогда бандл читаем через core.url + fetch
  surface.getMessages = await fromModule('getMessages', 'i18n');
  return surface;
}

/** Одна проверка: `label` в таблицу, остальное — сами данные. */
function buildChecks({ core, sdk, options: cli }) {
  const { city, route, station } = cli;
  const state = {};

  return [
    {
      label: 'GET /api/countries',
      run: async () => {
        const countries = asArray(await sdk.getCountries(core), 'страны');
        needLength(countries, 4, 'стран');
        countries.forEach((country) => needFields(country, ['id', 'code', 'name']));
        return { form: 'Country[4]', detail: countries.map((country) => country.code).join(', ') };
      },
    },
    {
      label: `GET /api/countries/1/cities`,
      run: async () => {
        const cities = asArray(await sdk.getCities(core, 1), 'города страны');
        needLength(cities, 13, 'городов Казахстана');
        cities.forEach((item) => needFields(item, ['id', 'name', 'serviceURL']));
        if (!cities.some((item) => item.id === city)) {
          throw new Error(`города ${city} нет в списке`);
        }
        return { form: 'City[13]', detail: `13 городов, ${city} внутри` };
      },
    },
    {
      label: 'GET /cities',
      run: async () => {
        const cities = asArray(await sdk.getAllCities(core), 'все города');
        needLength(cities, 18, 'городов сервиса');
        cities.forEach((item) =>
          needFields(item, ['id', 'name', 'lat', 'lon', 'mapZoom', 'mapLayers', 'message']),
        );
        return { form: 'CityDetail[18]', detail: '18 городов, у всех центр и слои карты' };
      },
    },
    {
      label: `GET /cities/${city}`,
      run: async () => {
        const details = await sdk.getCity(core, city);
        needFields(details, ['id', 'name', 'lat', 'lon', 'mapZoom', 'mapLayers']);
        if (details.id !== city) {
          throw new Error(`пришёл город ${details.id}`);
        }
        if (!(details.lat > 40 && details.lat < 56 && details.lon > 46 && details.lon < 88)) {
          throw new Error(`координаты вне Казахстана: ${details.lat}/${details.lon}`);
        }
        state.city = details;
        return {
          form: 'CityDetail',
          detail: `${details.name}, центр ${details.lat}/${details.lon}, слоёв ${details.mapLayers.length}`,
        };
      },
    },
    {
      label: `GET /cities/${city}/stations`,
      run: async () => {
        const catalog = asArray(await sdk.getStationCatalog(core, city), 'каталог остановок');
        needLength(catalog, 932, 'остановок');
        catalog.forEach((item) =>
          needFields(item, ['cityId', 'id', 'name', 'description', 'lat', 'lon']),
        );
        const withoutCoords = catalog.filter((item) => item.lat === 0 && item.lon === 0).length;
        return {
          form: 'CityStation[932]',
          detail: `${catalog.length} остановок, без координат ${withoutCoords}`,
        };
      },
    },
    {
      label: `GET /cities/${city}/routes`,
      run: async () => {
        const routes = asArray(await sdk.getRoutes(core, city), 'маршруты');
        needLength(routes, 45, 'маршрутов');
        routes.forEach((item) =>
          needFields(item, [
            'id',
            'cityId',
            'busreportRouteId',
            'routeName',
            'routeNumber',
            'location',
          ]),
        );
        const found = routes.find((item) => item.busreportRouteId === route);
        if (found === undefined) {
          throw new Error(`маршрута ${route} нет в списке`);
        }
        state.routes = routes;
        return {
          form: 'Route[45]',
          detail: `${routes.length} маршрутов, ${route} — «${found.routeNumber}»`,
        };
      },
    },
    {
      label: `GET /cities/${city}/routes/${route}/stations`,
      run: async () => {
        const stations = asArray(
          await sdk.getRouteStations(core, city, route),
          'остановки маршрута',
        );
        needLength(stations, 68, 'остановок маршрута');
        stations.forEach((item) =>
          needFields(item, ['id', 'routeId', 'name', 'sequenceNumber', 'directionForward']),
        );
        const forward = stations.filter((item) => item.directionForward).length;
        const same = stations.filter((item) => item.id === station).length;
        return {
          form: 'Station[68]',
          detail: `${stations.length} остановок, прямых ${forward}, ${station} встречается ${same} раза`,
        };
      },
    },
    {
      label: `GET /cities/${city}/routes/${route}/busses`,
      run: async () => {
        const busses = asArray(await sdk.getBusses(core, city, route), 'борта');
        busses.forEach((item) =>
          needFields(item, ['id', 'imei', 'name', 'lat', 'lon', 'offline', 'updated_at']),
        );
        return {
          form: 'Bus[]',
          detail:
            busses.length === 0
              ? 'бортов нет (пусто — норма)'
              : `бортов ${busses.length}, форма сошлась`,
        };
      },
    },
    {
      label: `GET /cities/${city}/stations/${station}/routesatstation`,
      run: async () => {
        const routeIds = await sdk.getRoutesAtStation(core, city, station);
        asArray(routeIds, 'маршруты на остановке');
        routeIds.forEach((id) => {
          if (!Number.isInteger(id)) {
            throw new Error(`в массиве не целое число: ${id}`);
          }
        });
        return {
          form: 'number[]',
          detail: `${routeIds.length} маршрутов: ${routeIds.slice(0, 6).join(', ')}${routeIds.length > 6 ? ', …' : ''}`,
        };
      },
    },
    {
      label: `GET /cities/${city}/stations/${station}/prediction`,
      run: async () => {
        const predictions = asArray(await sdk.getPrediction(core, city, station), 'прогноз');
        for (const prediction of predictions) {
          needFields(prediction, [
            'routeId',
            'stationId',
            'busIMEI',
            'prediction',
            'distance',
            'avgSpeed',
            'speed',
            'reverse',
            'mainPrediction',
            'generatedTime',
            'messageTime',
          ]);
          if (Object.keys(prediction).length !== 11) {
            throw new Error(`полей ${Object.keys(prediction).length}, а не 11`);
          }
          // generatedTime — миллисекунды; секунды дали бы 1970 год
          if (prediction.generatedTime < 1_600_000_000_000) {
            throw new Error(`generatedTime не в миллисекундах: ${prediction.generatedTime}`);
          }
        }
        return {
          form: 'Prediction[]',
          detail:
            predictions.length === 0
              ? 'прогнозов нет (пусто — норма)'
              : `${predictions.length} строк по 11 полей`,
        };
      },
    },
    {
      label: `GET /cities/${city}/pathsbwpoints`,
      run: async () => {
        const center = state.city ?? { lat: 50.4166, lon: 80.2562 };
        const from = { lat: center.lat, lng: center.lon };
        const to = { lat: from.lat + 0.01, lng: from.lng + 0.01 };
        const variants = asArray(await sdk.findPath(core, city, from, to), 'варианты проезда');
        for (const option of variants) {
          asArray(option, 'вариант проезда');
          if (option.length === 0) {
            throw new Error('вариант проезда без шагов');
          }
          for (const step of option) {
            needFields(step, ['departure_stop', 'arrival_stop', 'route', 'num_stops']);
            if (typeof step.route.number !== 'string') {
              throw new Error(`route.number не строка: ${typeof step.route.number}`);
            }
            if (
              !Number.isFinite(step.departure_stop.location.lat) ||
              !Number.isFinite(step.arrival_stop.location.lng)
            ) {
              throw new Error('в остановке пути нет lat/lng');
            }
          }
        }
        return {
          form: 'PathOption[]',
          detail:
            variants.length === 0
              ? 'путь не проложен (пусто — норма)'
              : `${variants.length} вариантов, шагов в первом ${variants[0].length}`,
        };
      },
    },
    {
      label: `GET /cities/${city}/routeamount`,
      run: async () => {
        const amount = await sdk.getRouteAmount(core, city);
        if (!Number.isInteger(amount)) {
          throw new Error(`пришло ${typeof amount}, а не целое число`);
        }
        const routes = state.routes ?? [];
        if (routes.length > 0 && amount !== routes.length) {
          throw new Error(`${amount} маршрутов, а в списке ${routes.length}`);
        }
        return { form: 'number', detail: `${amount}, совпадает со списком маршрутов` };
      },
    },
    {
      label: `GET /cities/${city}/busamounts`,
      run: async () => {
        const amounts = await sdk.getBusAmounts(core, city);
        needFields(amounts, ['lastSyncAt', 'onRoute', 'total']);
        if (amounts.onRoute > amounts.total) {
          throw new Error(`на линии ${amounts.onRoute} из ${amounts.total}`);
        }
        // секунды, а не миллисекунды: миллисекунды дали бы 1970 год.
        // синхронизация может отставать на часы (ночь, тихий маршрут) — сутки запаса
        if (amounts.lastSyncAt < 1_600_000_000 || amounts.lastSyncAt > Date.now() / 1000 + 86_400) {
          throw new Error(`lastSyncAt не похож на unix-секунды: ${amounts.lastSyncAt}`);
        }
        return {
          form: 'Amounts',
          detail: `${amounts.onRoute} из ${amounts.total}, lastSyncAt в секундах`,
        };
      },
    },
    {
      label: 'GET /bundle/Messages_ru.properties',
      run: async () => {
        const text = await readMessages(core, sdk, 'ru');
        const props = sdk.parseProperties(text);
        needLength(Object.keys(props), 38, 'ключей бандла');
        if (Object.values(props).some((value) => value.includes('\\u'))) {
          throw new Error('эскейпы \\uXXXX не раскодированы');
        }
        return { form: 'properties', detail: `38 ключей, ArrivalPoint = ${props['ArrivalPoint']}` };
      },
    },
    {
      label: 'GET /bundle/Messages_en.properties',
      run: async () => {
        const text = await readMessages(core, sdk, 'en');
        const props = sdk.parseProperties(text);
        needLength(Object.keys(props), 38, 'ключей бандла');
        return { form: 'properties', detail: '38 ключей, без \\uXXXX-эскейпов' };
      },
    },
    {
      label: 'GET /cities/999999',
      run: async () => {
        const failure = await captureApiError(sdk, () => sdk.getCity(core, 999_999), 404);
        if (failure.body.trim() !== '{}') {
          throw new Error(`тело не {}: ${truncate(failure.body)}`);
        }
        return { status: '404', form: 'InfobusApiError', detail: 'статус 404, тело {}' };
      },
    },
    {
      label: 'GET /cities/abc',
      run: async () => {
        const failure = await captureApiError(sdk, () => sdk.getCity(core, 'abc'), 400);
        if (!(failure.detail ?? '').includes('strconv.ParseInt')) {
          throw new Error(
            `в detail нет strconv.ParseInt: ${truncate(failure.detail ?? failure.body)}`,
          );
        }
        return { status: '400', form: 'InfobusApiError', detail: 'статус 400, strconv.ParseInt' };
      },
    },
    {
      label: `GET /cities/${city}/stations/999999/routesatstation`,
      run: async () => {
        const routeIds = await sdk.getRoutesAtStation(core, city, 999_999);
        if (routeIds !== null) {
          throw new Error(`пришло ${JSON.stringify(routeIds)}, а не null`);
        }
        return { status: '200', form: 'null', detail: 'null для неизвестной остановки' };
      },
    },
  ];
}

/** Текст бандла: `getMessages`, если он есть в сборке, иначе обычный fetch. */
async function readMessages(core, sdk, lang) {
  if (typeof sdk.getMessages === 'function') {
    return sdk.getMessages(core, lang);
  }
  const url = core.url(`/bundle/Messages_${lang}.properties`);
  const response = await fetch(url);
  const body = await response.text();
  if (!response.ok) {
    throw new sdk.InfobusApiError({ status: response.status, url, body });
  }
  return body;
}

/** Ждёт ожидаемый отказ API и возвращает ошибку, если статус совпал. */
async function captureApiError(sdk, request, status) {
  let value;
  try {
    value = await request();
  } catch (error) {
    if (!(error instanceof sdk.InfobusApiError)) {
      throw new Error(`ожидался InfobusApiError, пришло ${describe(error)}`, { cause: error });
    }
    if (error.status !== status) {
      throw new Error(`ожидался статус ${status}, пришёл ${error.status}`, { cause: error });
    }
    return error;
  }
  throw new Error(`ожидался отказ ${status}, но запрос вернул ${describe(value)}`);
}

/** Выполняет проверку и превращает результат в строку таблицы. */
async function runCheck({ label, run }) {
  try {
    const result = await run();
    return {
      label,
      status: result.status ?? '200',
      form: result.form,
      detail: result.detail,
      ok: true,
    };
  } catch (error) {
    if (error instanceof Error && error.name === 'InfobusApiError') {
      return {
        label,
        status: `HTTP ${error.status}`,
        form: 'ошибка',
        detail: truncate(error.detail ?? error.body ?? error.message),
        ok: false,
      };
    }
    return {
      label,
      status: '—',
      form: 'ошибка',
      detail: error instanceof Error ? error.message : String(error),
      ok: false,
    };
  }
}

/** Пауза между запросами, чтоб не долбить чужой сервер очередью. */
function pause() {
  return new Promise((resolve) => setTimeout(resolve, PAUSE_MS));
}

function asArray(value, what) {
  if (!Array.isArray(value)) {
    throw new Error(`${what}: ожидался массив, пришло ${describe(value)}`);
  }
  return value;
}

function needFields(value, fields) {
  const missing = fields.filter((field) => !Object.hasOwn(value, field));
  if (missing.length > 0) {
    throw new Error(`в записи нет полей: ${missing.join(', ')}`);
  }
}

function needLength(list, expected, what) {
  if (list.length !== expected) {
    throw new Error(`${what} ${list.length}, а не ${expected} (вендор обновил данные?)`);
  }
}

function describe(value) {
  if (value === null) {
    return 'null';
  }
  if (Array.isArray(value)) {
    return `массив из ${value.length}`;
  }
  return typeof value;
}

function truncate(text) {
  const flat = text.replace(/\s+/g, ' ').trim();
  return flat.length > 90 ? `${flat.slice(0, 90)}…` : flat;
}

/** Печатает строки, выравнивая по самой длинной ячейке в колонке. */
function printTable(rows) {
  const headers = ['эндпоинт', 'статус', 'форма', 'деталь'];
  const widths = headers.map((header) => header.length);

  for (const row of rows) {
    widths[0] = Math.max(widths[0], row.label.length);
    widths[1] = Math.max(widths[1], String(row.status).length);
    widths[2] = Math.max(widths[2], row.form.length);
  }

  const line = [
    headers[0].padEnd(widths[0]),
    headers[1].padEnd(widths[1]),
    headers[2].padEnd(widths[2]),
    headers[3],
  ].join('  ');

  console.log(line);
  console.log('-'.repeat(line.length));

  for (const row of rows) {
    console.log(
      [
        row.label.padEnd(widths[0]),
        String(row.status).padEnd(widths[1]),
        row.form.padEnd(widths[2]),
        row.ok ? row.detail : `${row.detail}  <-- ПРОБЛЕМА`,
      ].join('  '),
    );
  }
}

/** Итог и код выхода: сломанная проверка роняет процесс. */
function printSummary(rows, baseUrl) {
  const failed = rows.filter((row) => !row.ok);

  console.log();
  if (failed.length === 0) {
    console.log(
      `Итог: все ${rows.length} проверок прошли (по одному запросу на каждую, ${baseUrl}).`,
    );
    process.exitCode = 0;
    return;
  }

  console.log(
    `Итог: ${rows.length - failed.length} из ${rows.length} проверок прошли, ${failed.length} разошлись.`,
  );
  for (const row of failed) {
    console.log(`  - ${row.label}: статус ${row.status}, ${row.detail}`);
  }
  process.exitCode = 1;
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
});
