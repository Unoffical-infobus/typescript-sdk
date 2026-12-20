#!/usr/bin/env node
/* global console, process */
/**
 * Поиск остановки по названию. Серверного поиска в API нет: каталог города
 * качается один раз, фильтрация — локальная.
 *
 *     npm run build
 *     node examples/station-search.mjs "мясокомбинат"
 *     node examples/station-search.mjs "вокзал" --city 6
 *     node examples/station-search.mjs              # без запроса — первые 10
 *
 * Названия приходят не нормализованными (регистр, кавычки, «ё», двойные
 * пробелы), а у части остановок координаты нулевые — это «координат нет»,
 * такие записи из выдачи выкидываем.
 */
import { InfobusApiError, InfobusClient } from '../dist/index.js';

const DEFAULT_CITY_ID = 6; // Семей
const TOP = 10;

const USAGE = `Поиск остановки в каталоге города.

  node examples/station-search.mjs [запрос] [--city <id>]

  --city <id>   cityId, по умолчанию ${DEFAULT_CITY_ID} (Семей)
  --help        эта справка`;

const options = readArgs(process.argv.slice(2));
const client = new InfobusClient({ timeoutMs: 30_000 });

try {
  const catalog = await client.stationCatalog(options.cityId);
  const located = catalog.filter((station) => station.lat !== 0 || station.lon !== 0);

  // Пустой запрос — не фильтр, а «покажи начало каталога».
  const needle = normalize(options.query);
  const found = located
    .filter((station) => needle === '' || normalize(station.name).includes(needle))
    .sort((a, b) => a.name.localeCompare(b.name, 'ru'));

  console.log(
    `Город ${options.cityId}: остановок ${catalog.length}, с координатами ${located.length}`,
  );
  if (needle === '') {
    console.log(`Запрос не задан — первые ${TOP} по алфавиту`);
  } else {
    console.log(`Поиск «${options.query}»: найдено ${found.length}`);
  }

  for (const station of found.slice(0, TOP)) {
    const description = station.description.trim();
    console.log(
      `  [${station.id}] ${station.name.trim()} — ` +
        `${station.lat.toFixed(5)}, ${station.lon.toFixed(5)}` +
        (description === '' ? '' : ` (${description})`),
    );
  }

  if (found.length > TOP) {
    console.log(`  … ещё ${found.length - TOP}`);
  } else if (found.length === 0) {
    console.log('  Ничего не нашлось — попробуйте короче: «мясо», «вокзал».');
  }
} catch (error) {
  process.exitCode = reportError(error);
}

/** Разбирает аргументы: запрос — первый позиционный, город — опцией. */
function readArgs(argv) {
  let query = '';
  let cityId = DEFAULT_CITY_ID;

  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === '--city') {
      cityId = positiveInt(argv[index + 1], '--city');
      index += 1;
    } else if (arg.startsWith('--city=')) {
      cityId = positiveInt(arg.slice('--city='.length), '--city');
    } else if (arg === '--help' || arg === '-h') {
      console.log(USAGE);
      process.exit(0);
    } else {
      query = arg;
    }
  }

  return { query, cityId };
}

/** Приводит название к сравнимому виду: регистр, «ё», кавычки и пунктуация — вон. */
function normalize(text) {
  return text
    .toLowerCase()
    .replaceAll('ё', 'е')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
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
