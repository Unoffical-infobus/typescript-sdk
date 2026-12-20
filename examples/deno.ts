/**
 * Deno: тот же клиент, никаких Node-полифиллов.
 *
 * Запуск из корня репозитория (нужен собранный dist):
 *
 *     npm run build
 *     deno run --allow-net=infobus.kz examples/deno.ts
 *     deno run --allow-net=infobus.kz examples/deno.ts 6 472
 *
 * ## Почему импорт по пути, а не `npm:`
 *
 * Для пользователя пакета правильный импорт — `npm:infobus-kz@^0.1.0`: Deno 2
 * тянет tarball из npm, кэширует его и берёт типы из `exports`-поля пакета,
 * ровно как Node. Так и надо писать в своём проекте:
 *
 *     import { InfobusClient } from 'npm:infobus-kz@^0.1.0';
 *
 * Здесь же стоит путь до `../dist/index.js`, потому что этот файл живёт в
 * репозитории пакета и запускается до публикации — `npm:`-спецификатор
 * указывал бы в пустоту. CDN (`https://esm.sh/...`) не берём намеренно: это
 * лишний посредник, который пересобирает пакет и теряет карту версий.
 *
 * Побочный эффект локального импорта: типов у него нет (Deno не ищет `.d.ts`
 * рядом с обычным `.js`), поэтому типы строк прогноза здесь выписаны руками.
 * С `npm:infobus-kz` они приходят из пакета и выписывать ничего не нужно.
 */
import { InfobusApiError, InfobusClient, formatPrediction } from '../dist/index.js';

/** Поля прогноза, которые нужны этому скрипту. */
type Arrival = {
  prediction: number;
  distance: number;
  speed: number;
  reverse: boolean;
  routeId: number;
};

/** Семей. */
const CITY_ID = 6;
/** «Мясокомбинат (3)» — остановка по умолчанию. */
const STATION_ID = 472;

const cityId = positiveInt(Deno.args[0], CITY_ID);
const stationId = positiveInt(Deno.args[1], STATION_ID);

const client = new InfobusClient({ timeoutMs: 10_000 });

try {
  const rows = (await client.prediction(cityId, stationId)) as Arrival[];
  rows.sort((a, b) => a.prediction - b.prediction);

  if (rows.length === 0) {
    console.log(`Остановка ${stationId}: прогноза нет, движение завершено`);
  } else {
    console.log(`Остановка ${stationId} (город ${cityId}), борта через:`);
    for (const row of rows) {
      const speed = row.speed < 0 ? 'скорость неизвестна' : `${row.speed} км/ч`;
      console.log(
        `  маршрут ${row.routeId}: ${formatPrediction(row.prediction)}, ` +
          `${row.distance} м, ${speed}${row.reverse ? ', обратное направление' : ''}`,
      );
    }
  }
} catch (error) {
  if (error instanceof InfobusApiError) {
    console.error(`API ответил ${error.status}${error.detail ? `: ${error.detail}` : ''}`);
    console.error(`  ${error.url}`);
  } else {
    console.error(error instanceof Error ? error.message : String(error));
  }
  Deno.exitCode = 1;
}

/**
 * Читает положительное целое из аргумента командной строки.
 *
 * @param raw аргумент как он пришёл
 * @param fallback что взять, если аргумента нет или он кривой
 * @returns id для запроса
 */
function positiveInt(raw: string | undefined, fallback: number): number {
  if (raw === undefined) {
    return fallback;
  }
  const value = Number(raw);
  return Number.isInteger(value) && value > 0 ? value : fallback;
}
